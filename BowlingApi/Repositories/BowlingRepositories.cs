using BowlingApi.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace BowlingApi.Repositories;

public interface IGameRepository
{
    Task<GameSession?> GetByIdAsync(Guid gameId, CancellationToken ct = default);
    Task<bool> HasActiveGameAsync(CancellationToken ct = default);
    Task AddAsync(GameSession session, CancellationToken ct = default);
}

public interface IPlayerRepository
{
    Task<Player?> GetByIdAsync(Guid playerId, CancellationToken ct = default);
    Task AddRangeAsync(IEnumerable<Player> players, CancellationToken ct = default);
}

public interface ITurnRepository
{
    Task AddRangeAsync(IEnumerable<Turn> turns, CancellationToken ct = default);
    Task<List<Turn>> GetByGameAndPlayerAsync(Guid gameId, Guid playerId, CancellationToken ct = default);
}

public interface IUnitOfWork
{
    Task<IDbContextTransaction> BeginTransactionAsync(CancellationToken ct = default);
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

public sealed class GameRepository : IGameRepository
{
    private readonly BowlingDbContext _db;
    public GameRepository(BowlingDbContext db) => _db = db;

    public Task<GameSession?> GetByIdAsync(Guid gameId, CancellationToken ct = default) =>
        _db.GameSessions
            .Include(g => g.Players)
            .Include(g => g.Turns)
            .FirstOrDefaultAsync(g => g.GameSessionId == gameId, ct);

    public Task<bool> HasActiveGameAsync(CancellationToken ct = default) =>
        _db.GameSessions.AnyAsync(g => g.Status == "InProgress", ct);

    public async Task AddAsync(GameSession session, CancellationToken ct = default) =>
        await _db.GameSessions.AddAsync(session, ct);
}

public sealed class PlayerRepository : IPlayerRepository
{
    private readonly BowlingDbContext _db;
    public PlayerRepository(BowlingDbContext db) => _db = db;

    public Task<Player?> GetByIdAsync(Guid playerId, CancellationToken ct = default) =>
        _db.Players.FirstOrDefaultAsync(p => p.PlayerId == playerId, ct);

    public Task AddRangeAsync(IEnumerable<Player> players, CancellationToken ct = default) =>
        _db.Players.AddRangeAsync(players, ct);
}

public sealed class TurnRepository : ITurnRepository
{
    private readonly BowlingDbContext _db;
    public TurnRepository(BowlingDbContext db) => _db = db;

    public Task AddRangeAsync(IEnumerable<Turn> turns, CancellationToken ct = default) =>
        _db.Turns.AddRangeAsync(turns, ct);

    public Task<List<Turn>> GetByGameAndPlayerAsync(Guid gameId, Guid playerId, CancellationToken ct = default) =>
        _db.Turns
            .Where(t => t.GameSessionId == gameId && t.PlayerId == playerId)
            .OrderBy(t => t.TurnNumber)
            .ToListAsync(ct);
}

public sealed class UnitOfWork : IUnitOfWork
{
    private readonly BowlingDbContext _db;
    public UnitOfWork(BowlingDbContext db) => _db = db;

    public Task<IDbContextTransaction> BeginTransactionAsync(CancellationToken ct = default) =>
        _db.Database.BeginTransactionAsync(ct);

    public Task<int> SaveChangesAsync(CancellationToken ct = default) =>
        _db.SaveChangesAsync(ct);
}
