using LibManagarr.Api.Models;
using LibManagarr.Api.Services.Backup;
using Microsoft.Data.Sqlite;

namespace LibManagarr.Api.Services;

public sealed class SqliteWebhookIssueStore(StoragePaths paths, BackupOperationCoordinator writes, SymlinkChangeHub changes) : IWebhookIssueStore
{
    private readonly BackupWriteGate gate = new(writes);
    private volatile bool initialized;

    private SqliteConnection Connection() => new(new SqliteConnectionStringBuilder { DataSource = paths.DatabasePath }.ToString());

    public async Task<IReadOnlyList<WebhookIssue>> GetAllAsync(CancellationToken token)
    {
        if (!initialized) await WriteAsync(null, token);
        await using var connection = Connection();
        await connection.OpenAsync(token);
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT kind, instance_id, reason, detail, first_detected_at, last_checked_at FROM webhook_issues";
        await using var reader = await command.ExecuteReaderAsync(token);
        List<WebhookIssue> issues = [];
        while (await reader.ReadAsync(token))
            issues.Add(new(Enum.Parse<ArrApplicationKind>(reader.GetString(0)), reader.GetString(1),
                Enum.Parse<WebhookIssueReason>(reader.GetString(2)), reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.GetDateTimeOffset(4), reader.GetDateTimeOffset(5)));
        return issues;
    }

    public Task SaveAsync(WebhookIssue issue, CancellationToken token) => WriteAsync(command =>
    {
        command.CommandText = """
            INSERT INTO webhook_issues (kind, instance_id, reason, detail, first_detected_at, last_checked_at)
            VALUES ($kind, $id, $reason, $detail, $first, $last)
            ON CONFLICT(kind, instance_id) DO UPDATE SET
                reason=excluded.reason, detail=excluded.detail, last_checked_at=excluded.last_checked_at
            """;
        command.Parameters.AddWithValue("$kind", issue.Kind.ToString());
        command.Parameters.AddWithValue("$id", issue.InstanceId);
        command.Parameters.AddWithValue("$reason", issue.Reason.ToString());
        command.Parameters.AddWithValue("$detail", (object?)issue.Detail ?? DBNull.Value);
        command.Parameters.AddWithValue("$first", issue.FirstDetectedAt);
        command.Parameters.AddWithValue("$last", issue.LastCheckedAt);
    }, token);

    public Task DeleteAsync(ArrApplicationKind kind, string instanceId, CancellationToken token) => WriteAsync(command =>
    {
        command.CommandText = "DELETE FROM webhook_issues WHERE kind=$kind AND instance_id=$id";
        command.Parameters.AddWithValue("$kind", kind.ToString());
        command.Parameters.AddWithValue("$id", instanceId);
    }, token);

    private async Task WriteAsync(Action<SqliteCommand>? configure, CancellationToken token)
    {
        await gate.WaitAsync(token);
        try
        {
            Directory.CreateDirectory(paths.ConfigDirectory);
            await using var connection = Connection();
            await connection.OpenAsync(token);
            using var command = connection.CreateCommand();
            if (!initialized)
            {
                command.CommandText = """
                    CREATE TABLE IF NOT EXISTS webhook_issues (
                        kind TEXT NOT NULL, instance_id TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT,
                        first_detected_at TEXT NOT NULL, last_checked_at TEXT NOT NULL,
                        PRIMARY KEY (kind, instance_id))
                    """;
                await command.ExecuteNonQueryAsync(token);
                initialized = true;
            }
            if (configure is null) return;
            configure(command);
            if (await command.ExecuteNonQueryAsync(token) > 0) changes.Publish("webhookIssues");
        }
        finally { gate.Release(); }
    }
}
