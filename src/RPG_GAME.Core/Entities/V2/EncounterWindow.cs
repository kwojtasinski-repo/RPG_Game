using System;

namespace RPG_GAME.Core.Entities.V2;

/// <summary>Effective durations pinned for one encounter. ContinuationGrace represents
/// the resolved margin for the continuation category. All timestamps use server time.</summary>
public sealed class TimingPolicy
{
    public TimingPolicy(TimeSpan idle, TimeSpan continuation, TimeSpan continuationGrace,
        TimeSpan offline, TimeSpan resume)
    {
        if (idle <= TimeSpan.Zero || continuation <= TimeSpan.Zero || offline <= TimeSpan.Zero ||
            resume <= TimeSpan.Zero || continuationGrace < TimeSpan.Zero)
            throw new ArgumentOutOfRangeException(nameof(idle), "Invalid encounter timing policy.");
        Idle = idle;
        Continuation = continuation;
        ContinuationGrace = continuationGrace;
        Offline = offline;
        Resume = resume;
    }

    public TimeSpan Idle { get; }
    public TimeSpan Continuation { get; }
    public TimeSpan ContinuationGrace { get; }
    public TimeSpan Offline { get; }
    public TimeSpan Resume { get; }
}

public enum WindowPhase { Playing, AwaitingContinuation, Offline, AwaitingResume, Expired }

/// <summary>A pure deadline transition. Check this window at the same conditional write
/// as an attack or expiry so a late worker cannot interrupt a newer exchange.</summary>
public sealed class EncounterWindow
{
    private readonly TimingPolicy policy;
    private readonly DateTimeOffset? promptAt;
    private readonly WindowPhase phase;
    private EncounterWindow(TimingPolicy policy, WindowPhase phase, DateTimeOffset deadline,
        DateTimeOffset? promptAt = null)
    {
        this.policy = policy;
        this.phase = phase;
        this.promptAt = promptAt;
        Deadline = deadline;
    }

    public DateTimeOffset Deadline { get; }
    public DateTimeOffset? PromptAt => promptAt;

    public static EncounterWindow Start(TimingPolicy policy, DateTimeOffset now)
    {
        var prompt = now + policy.Idle;
        return new EncounterWindow(policy, WindowPhase.Playing,
            prompt + policy.Continuation + policy.ContinuationGrace, prompt);
    }

    public WindowPhase At(DateTimeOffset now)
    {
        if (now >= Deadline) return WindowPhase.Expired;
        if (promptAt.HasValue && now >= promptAt.Value) return WindowPhase.AwaitingContinuation;
        return phase;
    }

    public EncounterWindow AfterAcceptedAttack(DateTimeOffset now) => At(now) switch
    {
        WindowPhase.Playing or WindowPhase.AwaitingContinuation or WindowPhase.AwaitingResume => Start(policy, now),
        _ => throw new InvalidOperationException("Encounter cannot accept an action.")
    };

    public EncounterWindow AfterDetectedDisconnect(DateTimeOffset now) => At(now) switch
    {
        WindowPhase.Playing or WindowPhase.AwaitingContinuation =>
            new EncounterWindow(policy, WindowPhase.Offline, now + policy.Offline),
        _ => this
    };

    public EncounterWindow AfterRecognizedReturn(DateTimeOffset now) =>
        At(now) == WindowPhase.Offline
            ? new EncounterWindow(policy, WindowPhase.AwaitingResume, now + policy.Resume)
            : this;
}
