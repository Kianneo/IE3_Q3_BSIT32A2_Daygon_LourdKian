using BowlingApi.DTO;
using BowlingApi.Services;
using Microsoft.AspNetCore.Mvc;

namespace BowlingApi.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class GameController : ControllerBase
{
    private readonly IGameService _gameService;

    public GameController(IGameService gameService)
    {
        _gameService = gameService;
    }

    [HttpPost("start")]
    public async Task<IActionResult> Start([FromBody] RegisterPlayersRequest request, CancellationToken ct)
    {
        var result = await _gameService.StartGameAsync(request, ct);
        return result.Error is not null
            ? StatusCode(result.StatusCode, new { message = result.Error })
            : StatusCode(result.StatusCode, result.Data);
    }

    [HttpPost("turn")]
    public async Task<IActionResult> RecordTurn([FromBody] RecordTurnRequest request, CancellationToken ct)
    {
        var result = await _gameService.RecordTurnAsync(request, ct);
        return result.Error is not null
            ? StatusCode(result.StatusCode, new { message = result.Error })
            : StatusCode(result.StatusCode, result.Data);
    }

    [HttpGet("scoreboard")]
    public async Task<IActionResult> GetScoreboard([FromQuery] Guid? gameId, [FromQuery] Guid? sessionId, CancellationToken ct)
    {
        var result = await _gameService.GetScoreboardAsync(gameId, sessionId, ct);
        return result.Error is not null
            ? StatusCode(result.StatusCode, new { message = result.Error })
            : StatusCode(result.StatusCode, result.Data);
    }

    [HttpPost("finish")]
    public async Task<IActionResult> Finish([FromBody] GameIdRequest? request, CancellationToken ct)
    {
        var result = await _gameService.FinishGameAsync(request?.GameId, request?.SessionId, ct);
        return result.Error is not null
            ? StatusCode(result.StatusCode, new { message = result.Error })
            : StatusCode(result.StatusCode, result.Data);
    }

    public sealed class GameIdRequest
    {
        public Guid? GameId { get; set; }
        public Guid? SessionId { get; set; }
    }
}
