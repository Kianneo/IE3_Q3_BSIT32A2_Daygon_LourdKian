namespace BowlingApi.Services;

public interface IScoringService
{
    (bool IsValid, string Error) ValidateScoreText(int turnNumber, string? scoreText);
    int CalculateTotalScore(IEnumerable<(int TurnNumber, string ScoreText)> turns);
}

public sealed class ScoringService : IScoringService
{
    public (bool IsValid, string Error) ValidateScoreText(int turnNumber, string? scoreText)
    {
        if (turnNumber < 1 || turnNumber > 10)
            return (false, "TurnNumber must be between 1 and 10.");

        if (string.IsNullOrWhiteSpace(scoreText))
            return (false, "ScoreText is required.");

        var text = scoreText.Trim();
        var tokens = text.Split(' ', StringSplitOptions.RemoveEmptyEntries);

        if (turnNumber < 10)
        {
            if (tokens.Length == 1)
            {
                return tokens[0] == "X"
                    ? (true, string.Empty)
                    : (false, "Single-token frame (F1-F9) must be 'X'.");
            }

            if (tokens.Length == 2)
            {
                if (!IsRoll(tokens[0], out int r1))
                    return (false, "Invalid first roll.");

                if (tokens[1] == "/")
                {
                    if (r1 < 0 || r1 > 9)
                        return (false, "Spare second roll '/' is invalid for this first roll.");
                    return (true, string.Empty);
                }

                if (!IsRoll(tokens[1], out int r2))
                    return (false, "Invalid second roll.");

                if (r1 + r2 >= 10)
                    return (false, "Open frame sum must be less than 10; use '/' for a spare.");

                return (true, string.Empty);
            }

            return (false, "Invalid ScoreText format for frames F1-F9.");
        }

        // Frame 10: min 2 rolls, max 3 rolls
        if (tokens.Length < 2 || tokens.Length > 3)
            return (false, "Frame 10 must have 2 or 3 tokens.");

        if (!IsRoll(tokens[0], out int f10First))
            return (false, "Invalid first roll in frame 10.");

        if (f10First == 10)
        {
            // Strike in F10: allows up to 3 tokens ("X b c" or "X b" if in progress)
            if (tokens.Length == 3)
            {
                if (!TryParseBonusRoll(tokens[1], out int b1) || !TryParseBonusRoll(tokens[2], out int b2))
                    return (false, "Invalid bonus rolls in frame 10 strike.");

                if (tokens[2] == "/" && b1 == 10)
                    return (false, "Invalid '/' after a strike in frame 10.");

                return (true, string.Empty);
            }

            if (tokens.Length == 2)
            {
                return TryParseBonusRoll(tokens[1], out _)
                    ? (true, string.Empty)
                    : (false, "Invalid bonus roll in frame 10 strike.");
            }
        }

        // Non-strike roll 1 in F10
        if (tokens[1] == "/")
        {
            if (f10First < 0 || f10First > 9)
                return (false, "Invalid spare in frame 10.");

            if (tokens.Length != 3 || !TryParseBonusRoll(tokens[2], out _))
                return (false, "Frame 10 spare requires a third bonus roll.");

            return (true, string.Empty);
        }

        if (!IsRoll(tokens[1], out int f10Second))
            return (false, "Invalid second roll in frame 10.");

        if (f10First + f10Second >= 10)
            return (false, "Frame 10 open frame sum must be less than 10.");

        if (tokens.Length != 2)
            return (false, "Frame 10 open frame cannot have a third roll.");

        return (true, string.Empty);
    }

    public int CalculateTotalScore(IEnumerable<(int TurnNumber, string ScoreText)> turns)
    {
        var ordered = turns.OrderBy(t => t.TurnNumber).ToList();
        var rolls = new List<int>();

        foreach (var (turnNumber, scoreText) in ordered)
        {
            if (string.IsNullOrWhiteSpace(scoreText) || scoreText == " ")
                continue;

            var tokens = scoreText.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);

            if (turnNumber < 10)
            {
                if (tokens.Length == 1 && tokens[0] == "X")
                {
                    rolls.Add(10);
                }
                else if (tokens.Length == 2)
                {
                    int r1 = int.Parse(tokens[0]);
                    rolls.Add(r1);
                    if (tokens[1] == "/")
                        rolls.Add(10 - r1);
                    else
                        rolls.Add(int.Parse(tokens[1]));
                }
            }
            else
            {
                int prevRoll = 0;
                for (int i = 0; i < tokens.Length; i++)
                {
                    var tok = tokens[i];
                    if (tok == "X")
                    {
                        rolls.Add(10);
                        prevRoll = 10;
                    }
                    else if (tok == "/")
                    {
                        int pins = 10 - prevRoll;
                        rolls.Add(pins);
                        prevRoll = pins;
                    }
                    else if (int.TryParse(tok, out int val))
                    {
                        rolls.Add(val);
                        prevRoll = val;
                    }
                }
            }
        }

        int total = 0;
        int idx = 0;

        for (int frame = 1; frame <= 9; frame++)
        {
            if (idx >= rolls.Count)
                break;

            if (rolls[idx] == 10) // Strike
            {
                if (idx + 2 < rolls.Count)
                    total += 10 + rolls[idx + 1] + rolls[idx + 2];
                idx += 1;
            }
            else
            {
                if (idx + 1 >= rolls.Count)
                    break;

                int frameSum = rolls[idx] + rolls[idx + 1];
                if (frameSum == 10) // Spare
                {
                    if (idx + 2 < rolls.Count)
                        total += 10 + rolls[idx + 2];
                }
                else
                {
                    total += frameSum;
                }
                idx += 2;
            }
        }

        // Frame 10 remaining rolls (capped at 30 max frame contribution)
        int f10Score = 0;
        while (idx < rolls.Count)
        {
            f10Score += rolls[idx];
            idx++;
        }
        total += Math.Min(f10Score, 30);

        return Math.Min(total, 300);
    }

    private static bool IsRoll(string token, out int pins)
    {
        if (int.TryParse(token, out pins) && pins >= 0 && pins <= 10)
            return true;
        pins = 0;
        return false;
    }

    private static bool TryParseBonusRoll(string token, out int pins)
    {
        if (token == "/")
        {
            pins = 0;
            return true;
        }
        return IsRoll(token, out pins);
    }
}
