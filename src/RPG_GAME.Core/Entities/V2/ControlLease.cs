using System;

namespace RPG_GAME.Core.Entities.V2;

/// <summary>Session control for one owner's encounter. The application authenticates
/// the owner and verifies encounter resumability before granting control.</summary>
public sealed record ControlLease
{
    public ControlLease(Guid battleId, Guid sessionId)
    {
        if (battleId == Guid.Empty || sessionId == Guid.Empty) throw new ArgumentException("Missing control identity.");
        BattleId = battleId;
        SessionId = sessionId;
    }

    public Guid BattleId { get; }
    public Guid SessionId { get; private init; }
    public long Revision { get; private init; }
    public DateTimeOffset? ReservedUntil { get; private init; }

    public bool CanAct(Guid session, long revision) =>
        session == SessionId && revision == Revision && ReservedUntil is null;

    public ControlLease Disconnect(Guid session, long revision, DateTimeOffset now, TimeSpan reservation)
    {
        if (!CanAct(session, revision) || reservation <= TimeSpan.Zero)
            throw new InvalidOperationException("Invalid disconnect.");
        return this with { ReservedUntil = now + reservation, Revision = checked(Revision + 1) };
    }

    public ControlLease Reconnect(Guid session, DateTimeOffset now)
    {
        if (session != SessionId || ReservedUntil is not DateTimeOffset deadline || now >= deadline)
            throw new InvalidOperationException("Reservation no longer belongs to this session.");
        return this with { ReservedUntil = null, Revision = checked(Revision + 1) };
    }

    public ControlLease TakeControl(Guid session, DateTimeOffset now)
    {
        if (session == Guid.Empty || ReservedUntil is not DateTimeOffset deadline || now < deadline)
            throw new InvalidOperationException("Control is still reserved.");
        return this with { SessionId = session, ReservedUntil = null, Revision = checked(Revision + 1) };
    }
}
