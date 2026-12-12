# Validate a slice

Review the named plan and the diff in a separate session from implementation. For a small direct fix, use the original request and give the verdict in the conversation. Identify the revision or working tree under review and follow the changed behavior from its real entry point. For example, a passing V2 encounter test proves the model calculation. To verify an effect in the running game, trace the call from Vue or the API and check the resulting observable state.

Re-run the relevant [checks](verification.md). For each acceptance criterion record the input, expected outcome, observed result and evidence in the plan's review section. Include the file or failing command for each finding. Keep implementation notes intact.

Set the plan's Status to `PASS` when every acceptance criterion has evidence, `CHANGES_REQUESTED` for a demonstrated defect, or `BLOCKED` when a required observation cannot be made. For a blocker, record the prerequisite and the exact check to resume. After a correction, revisit the finding and its affected criteria. Use prior evidence for unaffected criteria from the same reviewed baseline.
