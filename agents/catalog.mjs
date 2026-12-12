// Descriptions and procedures used by the native skill and role adapters.
// Paths are relative to the repository root.
export const skills = [
  ['plan-phase', 'Plan a multi-session RPG slice with observable acceptance criteria.', 'agents/plan.md'],
  ['implement-phase', 'Implement or resume a named RPG plan and prepare its handoff.', 'agents/implement.md'],
  ['validate-phase', 'Perform the single independent final review of an RPG change.', 'agents/validate.md'],
  ['quick-fix', 'Fix a localized regression in existing RPG behavior.', 'agents/verification.md',
    'Trace the failing action to its owner. Reproduce it at the nearest test level, fix it and run that check. Give the final reviewer the reproduction and result.'],
  ['ask-author', 'Resolve an open gameplay or architecture decision that changes the requested outcome.', 'docs/README.md',
    'Check the owning workshop or design document first. Show the concrete player-visible difference between the remaining choices. Record the answer there or in the active plan and continue independent work.'],
  ['analyze-feature', 'Trace a proposed gameplay feature across the current code and the target model.', 'docs/architecture/context-map.md',
    'Start with one player action, trace the live path and locate the test that observes it. Identify ownership, gaps and open decisions before sizing the slice.'],
  ['create-domain-rule', 'Add or change a combat, progression or session rule.', 'agents/areas.md',
    'Identify whether this is a V2 model change or part of the live game. Pin the inputs for a normal case and a boundary case. Test the owning entity and trace integration if live gameplay is requested.'],
  ['create-handler', 'Implement an RPG application command across handler and repository boundaries.', 'docs/architecture/application-composition.md',
    'Locate the existing registration and caller. Trace writes through the manager and repository, including partial failure or duplicate input when applicable. Treat the composition draft as target design.'],
  ['create-read-model', 'Project persisted battle, player or history state for a consumer.', 'docs/architecture/combat-and-persistence.md',
    'Identify the consumer and the authoritative persisted fields. Map missing or older records deliberately. Check that the view reproduces the stored outcome on reload.'],
  ['create-migration', 'Evolve a MongoDB document or index used by existing RPG saves.', 'agents/areas.md',
    'Inspect existing documents through their serializers and repository calls. Specify compatibility with old saves, index creation and a safe retry for any backfill. Verify on disposable data.'],
  ['create-concurrency-test', 'Test competing battle commands, control or writes at the persistence boundary.', 'docs/architecture/session-and-transport.md',
    'Choose the promised invariant from the requested slice. Coordinate two independent callers at the same state and assert both responses and the final durable record.'],
  ['create-integration-test', 'Exercise the RPG HTTP or gRPC service with the test host and MongoDB.', 'agents/verification.md',
    'Use the matching fixture under tests/RPG_GAME.IntegrationTests. Exercise the public client contract and assert the resulting response and relevant persisted state.'],
  ['design-ui', 'Design an RPG browser interaction or fight-screen state.', 'docs/patterns/vue-and-server.md',
    'Trace the player action and current API data. Show the visible states needed for this slice, including input readiness and recovery when applicable. Mark proposed server data explicitly.'],
  ['create-component', 'Implement or change a Vue component in the RPG browser client.', 'agents/areas.md',
    'Find the owning page and its current service, store or props. Exercise the component in the page and verify the user interaction with the UI checks.'],
  ['create-ui-integration-test', 'Test an RPG Vue interaction with controlled service responses.', 'src/RPG_GAME.UI/tests/unit',
    'Start from the existing Jest setup. Drive the interaction through a mounted component or page and observe the rendered state or emitted action.'],
  ['create-ui-e2e-test', 'Verify an RPG player journey through the browser and real backend.', 'agents/verification.md',
    'Specify the account, data, API and MongoDB prerequisites. Follow the real Vue entry point and verify the outcome after refresh when persistence is in scope. Record manual evidence if the slice has no browser automation harness.'],
  ['write-adr', 'Record an agreed technical decision for the RPG.', 'docs/README.md',
    'Link the decision to its existing owning architecture page. Record the problem, chosen option, reason and consequences. Distinguish an open proposal from an author decision.'],
  ['update-docs', 'Update RPG documentation after a behavior or design decision changes.', 'docs/README.md',
    'Update the page that owns the fact. Check its status against the current code, keep existing workshop history and update the index if navigation changed.'],
  ['maintain-setup', 'Change agent skills, roles, monitoring hooks or their repository adapters.', 'agents/README.md'],
];

export const roles = { implementer: 'implement-phase', 'final-validator': 'validate-phase' };

// Each variant owns its runtime instructions and resources in the native directory.
export const packagedSkills = [{
  name: 'skill-quality-validator',
  roots: ['.github/skills', '.agents/skills', '.claude/skills'],
}];
