# Debtulator project map

Debtulator is a local-first ledger for tracking money owed between people on iOS and Android. A linked account adds collaboration. A recorded repayment represents money that changed hands outside Debtulator.

| Area | Owning source |
| --- | --- |
| Product vision, requirements and acceptance status | [User stories](USER_STORIES.md), including [vision](USER_STORIES.md#1-product-vision), [release slices](USER_STORIES.md#27-recommended-release-slices) and [open product rules](USER_STORIES.md#29-product-rules-requiring-explicit-decisions). The [Blueprint viewer](../blueprint/README.md) reads those stories. |
| Work in progress, ideas and accepted delivery scope | [GitHub issues](https://github.com/SimmoM8/debtulator/issues) and [pull requests](https://github.com/SimmoM8/debtulator/pulls). Read the parent and native sub-issues. Verify implementation against the target branch. |
| UI/UX and prototypes | [Design index](design/README.md), [Morning Light](design/morning-light.md), [screen map](design/screens.md) and [runnable studies](design/prototypes/README.md). Check the owning design branch for a more recent checkpoint. |
| App identity and brand | [Approved receipt boat and exports](../mobile/assets/brand/README.md), [Morning Light visual language](design/morning-light.md) and [brand motion exploration](https://github.com/SimmoM8/debtulator/issues/52). |
| Mobile, API, sync and data | [Engineering rules](engineering/README.md), [architecture boundaries](engineering/ENVIRONMENTS_AND_BOUNDARIES.md), [database and migration notes](database/README.md), [debt and repayment design](REPAYMENT_DESIGN.md) and [repayment delivery and verification](REPAYMENT_PLAN.md). |
| Setup, quality and release | [Local setup](../README.md#run-locally), [quality gates](engineering/TESTING_AND_QUALITY.md), [CI](engineering/CI_CD.md) and [release workflow](engineering/RELEASE_WORKFLOW.md). |
| Business, marketing and cross-area planning | Debtulator's entry in the private shared project registry, available to authorised project agents. |

Check the current source for the status you need. Issue state tracks work. Design approval tracks a particular visual or interaction decision. A merged change establishes what reached the target branch. Release and deployment records establish what users received.

For update and handoff rules, see [AGENTS.md](../AGENTS.md).
