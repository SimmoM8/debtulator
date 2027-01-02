# Store releases

The [listing draft](STORE_LISTING_DRAFT.md) contains proposed store text and asset guidance.

Use the [store setup checklist](STORE_SETUP_CHECKLIST.md) to track the owner actions for each console.

## Family and friends beta

The public release is postponed. Use the store-signed `beta` EAS profile for TestFlight, with the EAS preview environment configured to a verified test API. The profile uses staging settings and increments build numbers. Keep test data isolated from production. Build both platforms when ready; submit only iOS to TestFlight while Play account issues remain open.

Before building, register the iOS bundle ID and app record, configure signing, verify the preview API and check the test database. Use fictional accounts. External family and friends need a TestFlight external group and Apple beta review for the first build. Invite by email. Beta review may still raise account-deletion concerns. TestFlight builds expire after 90 days.

From `mobile/`, after configuration and approval of any build charges, run `eas build --platform all --profile beta`. Submit the matching iOS build with `eas submit --platform ios --profile production --id BUILD_ID`. Keep Android unsubmitted. Record build IDs and use the acceptance checklist below.

## First release

The first public candidate is 0.9.0 using the existing interface. Morning Light follows in a later update. Build both platforms, submit iOS to TestFlight first, and hold Play submission pending account resolution. Store review and production access are controlled by Apple and Google.

1. Confirm Apple Developer membership, App Store Connect app record for `com.debtulator.app`, agreements and signing credentials. Confirm the Play Console app record for the same package and Play App Signing. Keep signing keys in EAS or an approved secret store.
2. Check Play Console production access. New personal accounts created after 13 November 2023 require 12 continuously opted-in closed testers for 14 days before applying. If this applies and testing has not started, a 1 January public release is not achievable. Start closed testing immediately.
3. Establish the production API URL and verify health, signup, email confirmation, sign-in and sync on real devices. The previously used Render beta endpoint was timing out in the 30 December check. Confirm the deployed SHA and database migration state. Supabase is live data. Do not reset it.
4. Configure `EXPO_PUBLIC_API_URL` in the EAS **production** environment as a plain-text public URL. Never put secrets in `EXPO_PUBLIC_*`. Confirm EAS signing credentials and the remote version counters exceed any builds already uploaded to either store. Use `eas build:version:set` if needed after checking both consoles.
5. Create an Expo access token with the required project access. Add it as `EXPO_TOKEN` to both GitHub environments `mobile-build` and `mobile-store-submission`. Configure Apple submission credentials and a Google service account with access to this app in EAS. The first Play upload may need to be done manually in Play Console before API submissions work.
6. Complete privacy policy and support URLs, store descriptions, screenshots, age ratings, data safety and Apple privacy declarations. Provide reviewer access and instructions for authenticated flows. Account creation requires in-app account deletion and a working Google deletion web URL. Verify actual deletion of associated data and document any legitimate retention before submission. No complete deletion flow was found in the current source.
7. Test a signed build on iOS and Android. Cover fresh install, upgrade with existing local data, offline creation and recovery, linked debt approval, repayment and correction, sign-out and sign-in, and API failure handling. Record device, build ID, SHA and results. Resolve blocking defects before public release.

## Repeatable release

1. Merge reviewed changes to `main` with the Integration Gate passing. Align `mobile/package.json` and `mobile/app.json` versions and draft release notes. For a stabilization line use `release/mobile/X.Y` as described in [Release Workflow](RELEASE_WORKFLOW.md).
2. Tag the approved commit `mobile-vX.Y.Z-rc.N` for internal testing or `mobile-vX.Y.Z` for the final candidate. Never move a tag. Push the tag after reviewing the exact SHA.
3. In GitHub Actions run **Mobile release** from `main` with that tag. It verifies ancestry and version, runs quality checks, checks production API health and builds both signed store binaries. The run records the exact SHA and EAS build IDs. Leave **submit** off for a build-only run.
4. For a fresh build and internal submission in one run, enable **submit** and select **ios**, **android**, or **both** in **submit_platform**. The default is **ios**. The `mobile-store-submission` environment requires reviewer approval. Submission sends the selected exact builds to TestFlight or Play internal testing. It does not publish to the public stores. The workflow currently builds again when rerun; to submit a previously tested build, use `eas submit --platform ios|android --profile production --id BUILD_ID --non-interactive --wait` from the matching tag after approval.
5. Test the exact uploaded builds. Select the approved build in App Store Connect, complete review and choose the desired release option. Promote the tested Android artifact in Play Console after any required closed testing and production access approval. Record store status, IDs and SHA in the release record. Use staged rollout for later updates where available.
6. For a fix, merge it to `main`, backport to the supported release line if needed, increment the patch version and create a new tag. Remote changes must remain compatible with installed versions. Deploy additive backend changes first and verify health. Roll forward database migrations.

GitHub environment secrets and EAS credentials are intentionally absent from source. Configure store permissions and review gates before the first run. Build success does not establish device acceptance or store approval.

## First candidate device acceptance

Record the build ID, source SHA, device and OS, date, and result for each run. Use fictional test accounts and records.

- Install cleanly, register, confirm email, sign in, reset password and sign out.
- Create a private debt and member, record a repayment, inspect the balance and history, then correct or delete a debt.
- Connect two accounts, accept or reject a shared debt request, record a repayment and check both ledgers.
- Create changes offline, reconnect, retry a failed sync and verify no duplicate or lost records.
- Upgrade an older installed build with local data and verify the data and sync queue survive.
- Verify API failure and expired-session recovery.
- Verify in-app account deletion fulfils the documented policy, including shared history for the other participant and local data cleanup. Use only disposable test accounts.
- Check privacy and support links, screenshots, reviewer access and iPad layout if iPad remains supported.
