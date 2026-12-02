using BowlingApi.Data;
using BowlingApi.DTO;
using BowlingApi.Repositories;
using Microsoft.EntityFrameworkCore;

namespace BowlingApi.Services;

public sealed class ServiceResult<T>
{
    public int StatusCode { get; init; }
    public string? Error { get; init; }
    public T? Data { get; init; }

    public static ServiceResult<T> Ok(T data, int statusCode = 200) =>
        new() { StatusCode = statusCode, Data = data };

    public static ServiceResult<T> Fail(int statusCode, string error) =>
        new() { StatusCode = statusCode, Error = error };
}

public interface IGameService
{
    Task<ServiceResult<StartGameResponse>> StartGameAsync(RegisterPlayersRequest request, CancellationToken ct = default);
    Task<ServiceResult<ScoreboardResponseDto>> RecordTurnAsync(RecordTurnRequest request, CancellationToken ct = default);
    Task<ServiceResult<ScoreboardResponseDto>> GetScoreboardAsync(Guid? gameId, Guid? sessionId, CancellationToken ct = default);
    Task<ServiceResult<ScoreboardResponseDto>> FinishGameAsync(Guid? gameId, Guid? sessionId, CancellationToken ct = default);
}

public sealed class GameService : IGameService
{
    private readonly IGameRepository _games;
    private readonly IPlayerRepository _players;
    private readonly ITurnRepository _turns;
    private readonly IUnitOfWork _uow;
    private readonly IScoringService _scoring;

    public GameService(
        IGameRepository games,
        IPlayerRepository players,
        ITurnRepository turns,
        IUnitOfWork uow,
        IScoringService scoring)
    {
        _games = games;
        _players = players;
        _turns = turns;
        _uow = uow;
        _scoring = scoring;
    }

    public async Task<ServiceResult<StartGameResponse>> StartGameAsync(RegisterPlayersRequest request, CancellationToken ct = default)
    {
        if (request.Players is null || request.Players.Length < 2 || request.Players.Length > 6)
            return ServiceResult<StartGameResponse>.Fail(400, "Players count must be between 2 and 6.");

        if (request.Players.Any(p => string.IsNullOrWhiteSpace(p)))
            return ServiceResult<StartGameResponse>.Fail(400, "Player names must be non-empty.");

        if (await _games.HasActiveGameAsync(ct))
            return ServiceResult<StartGameResponse>.Fail(409, "An active game session is already in progress.");

        var sessionId = Guid.NewGuid();
        var session = new GameSession
        {
            GameSessionId = sessionId,
            Status = "InProgress"
        };

        var orders = Enumerable.Range(1, request.Players.Length)
            .OrderBy(_ => Random.Shared.Next())
            .ToArray();

        var createdPlayers = new List<Player>();
        var createdTurns = new List<Turn>();

        for (int i = 0; i < request.Players.Length; i++)
        {
            var player = new Player
            {
                PlayerId = Guid.NewGuid(),
                GameSessionId = sessionId,
                Name = request.Players[i].Trim(),
                TurnOrder = orders[i]
            };
            createdPlayers.Add(player);

            for (int f = 1; f <= 10; f++)
            {
                createdTurns.Add(new Turn
                {
                    GameSessionId = sessionId,
                    PlayerId = player.PlayerId,
                    TurnId = $"F{f}",
                    TurnNumber = f,
                    ScoreText = " "
                });
            }
        }

        await using var tx = await _uow.BeginTransactionAsync(ct);
        await _games.AddAsync(session, ct);
        await _players.AddRangeAsync(createdPlayers, ct);
        await _turns.AddRangeAsync(createdTurns, ct);
        await _uow.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var response = new StartGameResponse
        {
            GameId = sessionId,
            SessionId = sessionId,
            Status = session.Status,
            Players = createdPlayers
                .OrderBy(p => p.TurnOrder)
                .Select(p => new PlayerDto
                {
                    PlayerId = p.PlayerId,
                    Name = p.Name,
                    TurnOrder = p.TurnOrder
                })
                .ToList()
        };

        return ServiceResult<StartGameResponse>.Ok(response, 201);
    }

    public async Task<ServiceResult<ScoreboardResponseDto>> RecordTurnAsync(RecordTurnRequest request, CancellationToken ct = default)
    {
        var idResult = ResolveSingleId(request.GameId, request.SessionId);
        if (!idResult.IsValid)
            return ServiceResult<ScoreboardResponseDto>.Fail(400, idResult.Error!);

        if (request.PlayerId == Guid.Empty)
            return ServiceResult<ScoreboardResponseDto>.Fail(400, "PlayerId is required.");

        if (!TryParseTurnId(request.TurnId, out int turnNumber))
            return ServiceResult<ScoreboardResponseDto>.Fail(400, "TurnId must be F1 through F10.");

        var validation = _scoring.ValidateScoreText(turnNumber, request.ScoreText);
        if (!validation.IsValid)
            return ServiceResult<ScoreboardResponseDto>.Fail(400, validation.Error);

        var session = await _games.GetByIdAsync(idResult.Id, ct);
        if (session is null)
            return ServiceResult<ScoreboardResponseDto>.Fail(404, "Game session not found.");

        var player = session.Players.FirstOrDefault(p => p.PlayerId == request.PlayerId);
        if (player is null)
            return ServiceResult<ScoreboardResponseDto>.Fail(404, "Player not found in game session.");

        var playerTurns = session.Turns
            .Where(t => t.PlayerId == request.PlayerId)
            .OrderBy(t => t.TurnNumber)
            .ToList();

        var targetTurn = playerTurns.FirstOrDefault(t => t.TurnNumber == turnNumber);
        if (targetTurn is null)
            return ServiceResult<ScoreboardResponseDto>.Fail(404, "Turn not found.");

        if (!string.IsNullOrWhiteSpace(targetTurn.ScoreText) && targetTurn.ScoreText != " ")
            return ServiceResult<ScoreboardResponseDto>.Fail(409, $"Turn {request.TurnId} has already been recorded.");

        // Enforce sequential frame progression per player (F1 -> F2 -> ... -> F10)
        bool hasPriorIncomplete = playerTurns.Any(t =>
            t.TurnNumber < turnNumber &&
            (string.IsNullOrWhiteSpace(t.ScoreText) || t.ScoreText == " "));

        if (hasPriorIncomplete)
            return ServiceResult<ScoreboardResponseDto>.Fail(409, "Cannot record turn out of order.");

        await using var tx = await _uow.BeginTransactionAsync(ct);
        targetTurn.ScoreText = request.ScoreText.Trim();
        try
        {
            await _uow.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException)
        {
            await tx.RollbackAsync(ct);
            return ServiceResult<ScoreboardResponseDto>.Fail(409, "Duplicate or conflicting turn submission.");
        }

        return ServiceResult<ScoreboardResponseDto>.Ok(BuildScoreboardDto(session), 200);
    }

    public async Task<ServiceResult<ScoreboardResponseDto>> GetScoreboardAsync(Guid? gameId, Guid? sessionId, CancellationToken ct = default)
    {
        var idResult = ResolveSingleId(gameId, sessionId);
        if (!idResult.IsValid)
            return ServiceResult<ScoreboardResponseDto>.Fail(400, idResult.Error!);

        var session = await _games.GetByIdAsync(idResult.Id, ct);
        if (session is null)
            return ServiceResult<ScoreboardResponseDto>.Fail(404, "Game session not found.");

        return ServiceResult<ScoreboardResponseDto>.Ok(BuildScoreboardDto(session), 200);
    }

    public async Task<ServiceResult<ScoreboardResponseDto>> FinishGameAsync(Guid? gameId, Guid? sessionId, CancellationToken ct = default)
    {
        var idResult = ResolveSingleId(gameId, sessionId);
        if (!idResult.IsValid)
            return ServiceResult<ScoreboardResponseDto>.Fail(400, idResult.Error!);

        var session = await _games.GetByIdAsync(idResult.Id, ct);
        if (session is null)
            return ServiceResult<ScoreboardResponseDto>.Fail(404, "Game session not found.");

        await using var tx = await _uow.BeginTransactionAsync(ct);
        session.Status = "Completed";
        await _uow.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return ServiceResult<ScoreboardResponseDto>.Ok(BuildScoreboardDto(session), 200);
    }

    private ScoreboardResponseDto BuildScoreboardDto(GameSession session)
    {
        var playerDtos = session.Players
            .OrderBy(p => p.TurnOrder)
            .Select(p =>
            {
                var orderedTurns = Enumerable.Range(1, 10)
                    .Select(num =>
                    {
                        var existing = session.Turns.FirstOrDefault(t => t.PlayerId == p.PlayerId && t.TurnNumber == num);
                        var scoreText = existing is null || string.IsNullOrEmpty(existing.ScoreText)
                            ? " "
                            : existing.ScoreText;
                        return new TurnDto
                        {
                            TurnId = $"F{num}",
                            TurnNumber = num,
                            ScoreText = scoreText
                        };
                    })
                    .ToList();

                int total = _scoring.CalculateTotalScore(orderedTurns.Select(t => (t.TurnNumber, t.ScoreText)));

                return new ScoreboardPlayerDto
                {
                    PlayerId = p.PlayerId,
                    PlayerName = p.Name,
                    TurnOrder = p.TurnOrder,
                    TotalScore = total,
                    Turns = orderedTurns
                };
            })
            .ToList();

        return new ScoreboardResponseDto
        {
            GameId = session.GameSessionId,
            SessionId = session.GameSessionId,
            Status = session.Status,
            Players = playerDtos
        };
    }

    private static (bool IsValid, Guid Id, string? Error) ResolveSingleId(Guid? gameId, Guid? sessionId)
    {
        bool hasGame = gameId.HasValue && gameId.Value != Guid.Empty;
        bool hasSession = sessionId.HasValue && sessionId.Value != Guid.Empty;

        if (hasGame && hasSession)
            return (false, Guid.Empty, "Provide either gameId or sessionId, not both.");

        if (!hasGame && !hasSession)
            return (false, Guid.Empty, "Either gameId or sessionId is required.");

        return (true, hasGame ? gameId!.Value : sessionId!.Value, null);
    }

    private static bool TryParseTurnId(string? turnId, out int turnNumber)
    {
        turnNumber = 0;
        if (string.IsNullOrWhiteSpace(turnId))
            return false;

        var trimmed = turnId.Trim();
        if (!trimmed.StartsWith("F", StringComparison.Ordinal))
            return false;

        if (!int.TryParse(trimmed[1..], out int num) || num < 1 || num > 10)
            return false;

        turnNumber = num;
        return true;
    }
}
