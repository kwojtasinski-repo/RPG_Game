using System;
using RPG_GAME.Core.Entities.V2;
using Xunit;

namespace RPG_GAME.UnitTests.Entities.V2;

public class EncounterTests
{
    private sealed class Rules : IProgressionRules
    {
        public decimal RequiredXp(int level) => 100;
        public decimal DefeatPenalty(PlayerProgress basis) => 8;
        public int MaximumHealth(int level) => 10 * level;
    }

    [Theory]
    [InlineData(20, 1, 12)]
    [InlineData(100, 2, 12)]
    public void Defeat_uses_the_correct_xp_basis(int reward, int expectedLevel, int expectedXp)
    {
        var basic = new ActionDefinition(Guid.NewGuid(), 1, 10, TimeSpan.Zero);
        var skill = new ActionDefinition(Guid.NewGuid(), 2, 12, TimeSpan.FromSeconds(3));
        var counter = new ActionDefinition(Guid.NewGuid(), 1, 100, TimeSpan.Zero);
        var enemyType = Guid.NewGuid();
        var first = new EnemySpawn(Guid.NewGuid(), enemyType, 5, reward, new[] { counter });
        var second = new EnemySpawn(Guid.NewGuid(), enemyType, 30, 0, new[] { counter });
        var definitions = new EncounterDefinitions("fixture", TimeSpan.FromSeconds(1),
            new[] { basic, skill }, new[] { first, second });
        var start = new Encounter(Guid.NewGuid(), Guid.NewGuid(), new PlayerProgress(1, 20), 9, definitions, new Rules());
        var now = DateTimeOffset.UnixEpoch;
        var kill = start.Attack(Guid.NewGuid(), first.InstanceId, basic.Id, now, _ => throw new Exception("Dead NPC countered"));
        Assert.Equal(-5, kill.Exchange.Effects[0].Delta);
        Assert.Equal(30, kill.Next.EnemyHealth);
        Assert.Equal(5, start.EnemyHealth);
        var nextAction = expectedLevel == 2 ? skill : basic;
        Assert.Throws<InvalidOperationException>(() => kill.Next.Attack(Guid.NewGuid(), second.InstanceId,
            nextAction.Id, now, _ => counter.Id));
        var loss = kill.Next.Attack(Guid.NewGuid(), second.InstanceId, nextAction.Id, now.AddSeconds(1), _ => counter.Id);
        Assert.Equal(EncounterOutcome.Defeat, loss.Next.Outcome);
        Assert.Equal(2, loss.Exchange.Effects.Length);
        Assert.Equal(new PlayerProgress(expectedLevel, expectedXp), loss.Next.Settle().Progress);
    }

    [Fact]
    public void Return_before_offline_expiry_grants_the_entire_prompt_once()
    {
        var start = DateTimeOffset.UnixEpoch;
        var policy = new TimingPolicy(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(15),
            TimeSpan.Zero, TimeSpan.FromMinutes(5), TimeSpan.FromSeconds(30));
        var offline = EncounterWindow.Start(policy, start).AfterDetectedDisconnect(start);
        var resumed = offline.AfterRecognizedReturn(start.AddSeconds(290));
        Assert.Equal(start.AddSeconds(320), resumed.Deadline);
        Assert.Equal(resumed.Deadline, resumed.AfterDetectedDisconnect(start.AddSeconds(300)).Deadline);
        Assert.Equal(WindowPhase.Expired, offline.AfterRecognizedReturn(start.AddMinutes(5)).At(start.AddMinutes(5)));
    }

    [Fact]
    public void Expired_reservation_allows_explicit_takeover_and_fences_old_commands()
    {
        var oldTab = Guid.NewGuid();
        var newTab = Guid.NewGuid();
        var start = DateTimeOffset.UnixEpoch;
        var initial = new ControlLease(Guid.NewGuid(), oldTab);
        var reserved = initial.Disconnect(oldTab, initial.Revision, start, TimeSpan.FromSeconds(3));
        Assert.Throws<InvalidOperationException>(() => reserved.TakeControl(newTab, start));
        var taken = reserved.TakeControl(newTab, start.AddSeconds(3));
        Assert.False(taken.CanAct(oldTab, initial.Revision));
        Assert.True(taken.CanAct(newTab, taken.Revision));
    }
}
