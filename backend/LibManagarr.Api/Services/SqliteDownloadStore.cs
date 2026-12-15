using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services.Backup;

namespace LibManagarr.Api.Services;

/// <summary>Download observations share the backed-up database and writer coordination.</summary>
public sealed class SqliteDownloadStore
{
    private readonly string connectionString;
    private readonly BackupWriteGate gate;

    public SqliteDownloadStore(StoragePaths paths, BackupOperationCoordinator writes)
    {
        Directory.CreateDirectory(paths.ConfigDirectory);
        connectionString = new SqliteConnectionStringBuilder { DataSource = paths.DatabasePath }.ToString();
        gate = new(writes);
    }

    public async Task<T> UpdateAsync<T>(ArrApplicationKind kind, string instanceId,
        Func<List<DownloadObservation>, T> update, DateTimeOffset now, CancellationToken token)
    {
        await gate.WaitAsync(token);
        try
        {
            await using SqliteConnection connection = new(connectionString);
            await connection.OpenAsync(token);
            await using (SqliteCommand schema = connection.CreateCommand())
            {
                schema.CommandText = """
                    CREATE TABLE IF NOT EXISTS download_observations (
                        kind TEXT NOT NULL, instance_id TEXT NOT NULL, observation_key TEXT NOT NULL,
                        observed_at TEXT NOT NULL, payload TEXT NOT NULL,
                        PRIMARY KEY (kind, instance_id, observation_key))
                    """;
                await schema.ExecuteNonQueryAsync(token);
            }
            await using SqliteTransaction transaction = (SqliteTransaction)await connection.BeginTransactionAsync(token);
            Dictionary<string, string> previous = [];
            List<DownloadObservation> rows = [];
            await using (SqliteCommand read = connection.CreateCommand())
            {
                read.Transaction = transaction;
                read.CommandText = "SELECT observation_key, payload FROM download_observations WHERE kind=$kind AND instance_id=$instance";
                read.Parameters.AddWithValue("$kind", kind.ToString());
                read.Parameters.AddWithValue("$instance", instanceId);
                await using SqliteDataReader reader = await read.ExecuteReaderAsync(token);
                while (await reader.ReadAsync(token))
                {
                    string json = reader.GetString(1);
                    DownloadObservation row = JsonSerializer.Deserialize<DownloadObservation>(json)!;
                    previous.Add(reader.GetString(0), json);
                    if (row.ObservedAt >= now.AddDays(-30)) rows.Add(row);
                }
            }
            T result = update(rows);
            HashSet<string> retained = rows.Select(row => row.Key).ToHashSet();
            foreach (string key in previous.Keys.Where(key => !retained.Contains(key)))
                await WriteAsync(connection, transaction, kind, instanceId, key, null, now, token);
            foreach (DownloadObservation row in rows)
            {
                string json = JsonSerializer.Serialize(row);
                if (previous.GetValueOrDefault(row.Key) != json)
                    await WriteAsync(connection, transaction, kind, instanceId, row.Key, json, row.ObservedAt, token);
            }
            await transaction.CommitAsync(token);
            return result;
        }
        finally { gate.Release(); }
    }

    private static async Task WriteAsync(SqliteConnection connection, SqliteTransaction transaction, ArrApplicationKind kind,
        string instance, string key, string? json, DateTimeOffset at, CancellationToken token)
    {
        await using SqliteCommand command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = json is null
            ? "DELETE FROM download_observations WHERE kind=$kind AND instance_id=$instance AND observation_key=$key"
            : """
                INSERT INTO download_observations (kind, instance_id, observation_key, observed_at, payload)
                VALUES ($kind,$instance,$key,$at,$payload)
                ON CONFLICT(kind,instance_id,observation_key) DO UPDATE SET observed_at=$at,payload=$payload
                """;
        command.Parameters.AddWithValue("$kind", kind.ToString());
        command.Parameters.AddWithValue("$instance", instance);
        command.Parameters.AddWithValue("$key", key);
        if (json is not null)
        {
            command.Parameters.AddWithValue("$at", at.ToString("O", CultureInfo.InvariantCulture));
            command.Parameters.AddWithValue("$payload", json);
        }
        await command.ExecuteNonQueryAsync(token);
    }
}
