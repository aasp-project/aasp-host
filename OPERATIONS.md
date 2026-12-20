# Host operations

[First installation](README.md) · [简体中文](OPERATIONS.zh-CN.md)

From `dist/delivery` use the same shell and `kit_command` function as the installation guide. For a later session restore the exact profile path and redefine the function. Do not run account creation again. Stop the host and back up the whole profile before changing it. The first example removes Todo and restores it. Use disposable data.

## Choose the Research workspace

Stop the host and run `kit_command account spaces`. Check the current ID and archive status. Without a selector, all four operations use the current **Research** workspace. Before the first launch this is `main`. To pin a destination, append `--space ID` to each command, for example `kit_command account rotate alice --space main`. The target appears on stderr before the change. Only create and rotate print a private code on stdout.

If Research was added to an existing independent profile and `account spaces` reports a null current ID, run `kit_command account bind --space ID` once. This initializes only a missing assignment, with external access off. It cannot replace an existing selection.

Use the ID, even after renaming. A selector does not switch the running application. Select the same workspace in the host before signing in. Matching names in different workspaces have separate codes, grants and records. Earlier accounts remain where they were created. Check `main` for misplaced accounts and suspend unwanted access there. No accounts or files are copied. Restore archived workspaces before administration. DSH supports only `main`.

1. Open the launch URL on this computer. After owner login, open `/aasp`.
2. Choose Todo or Research Workspace. Select 中文 for Chinese. For Research, sign in as `alice` with the code. Export permission is optional.
3. Stop with Ctrl+C. To try DSH, repeat with `--host dsh` and a separate empty profile.

## Change versions while stopped

```bash
kit_command status
kit_command remove todo
kit_command rollback
kit_command verify
```

The preview has one version per app. An upgrade without a newer release returns NO_CHANGE. Specify todo or research-workspace to change just one app. Without names, upgrade and remove cover all installed apps. Rollback rebuilds the previous selection from the pinned catalog. Each successful change replaces that history entry. Rolling back the first install removes all apps. Old code consumes disk space. Stop and back up the whole profile first. Only its owner should have write access. Never run a retained generation directly or share a writable profile across hosts.

On the independent host, both Uninstall and the delivery command retain workspace IDs, business data and accounts. They revoke the app’s model and component grants. Reinstalling or restoring the app by rollback requires fresh grants, even if the host ran in between. Simulated and live Todo stores are separate. To archive a workspace, reinstall removed apps and reassign all linked apps. Personal cannot be archived. DSH uses only the main workspace and process-level live configuration. Research account grants persist separately. Each live handoff still needs confirmation.

After interruption, run `kit_command status` first. It finishes committed revocations under lock. Check the selection before retrying or rolling back. On POLICY_RECOVERY_REQUIRED, stop and preserve the whole profile. Check free space and write permissions, then retry status. If files conflict, restore a verified complete backup in isolation and review grants before launch. Keep recovery files intact.

The CLI takes an exclusive profile lock through server execution. It checks format 1 snapshots and manifest policy, builds a fresh generation and checks the directory and UI assets on loopback with disposable storage before replacing current.json. Empty selections skip boot. Data remains in data/ across changes. A failed candidate leaves the active pointer in place. No automatic recovery after a later production fault, distributed locking, power-loss guarantee, schema migration or data restore is provided. Never run a generation directly against the same data. Use a fresh profile for another host or catalog.

Use only trusted packages and a trusted local environment. Hashes detect changes relative to the supplied catalog. There is no publisher signature or code sandbox. Staging starts application code. Local records and exports are plaintext. Account policy is local. Use account deny alice destination to revoke export permission while stopped.

## Optional live mode

New profiles start offline. Existing grants and saved credentials may persist across restarts. Set `AASP_DEMO_OFFLINE=1` to lock model traffic off on both hosts. The paired FrameInk demo sets this flag. It also disables website authorization. Local model simulation does not disable user-initiated downloads. Compatibility builds are offline only.

### Verify model access

The independent host reads external files once at startup. The selected named profile takes priority, followed by the local vault and then `--live`. Check the source, full HTTPS base URL and model in Model and Permissions. Use only endpoints trusted by the machine owner. A file edit does not redirect a running app. Revoke access before replacing the file, then stop and restart the host. Reopen the page and review the destination again. Old windows cannot grant access after a settings change or restart.

Changing the effective source, base URL or model on restart clears prior grants. A missing or invalid active configuration also clears them. Returning to the previous destination never restores cleared grants. A network outage alone does not change authorization. A successful revocation is saved before the app restarts. Check Permissions again after an interruption. Configure the app again if migrating from a grant that did not record the source.

Check the HTTPS origin and model before every send. The independent host accepts owner-managed HTTPS profiles. Each custom profile needs its own key. Use a private HTTPS OpenAI-compatible profile for the CLI and DSH. Replace all placeholders. Existing key-only files require re-entry with a destination. Todo defaults to read-only. Allow writes explicitly. A changed list stops further sends. Check prior effects before a new review. Credentials are local plaintext, including .model-key.json and environment files. On macOS use a private directory (0700), regular files (0600) and protected backups. Do not copy credentials into projects, screenshots or logs. Review the full base URL, including tenant paths. Never put secrets in the path. Requests reject redirects.

Todo shares the prompt, selected task, up to 50 tasks, six recent conversations, 12 recent actions and tool results. Research permits only bundled synthetic sources, with separate approval for each handoff. FrameInk previews its text and may issue multiple requests for a job. Cancel before sending to avoid charges. Revoking access cannot recall submitted data. On the independent host, stop current work first, then use Permissions and verify the change succeeded. A busy response means access is still active. For DSH stop the host, remove the live configuration and restart. Deny the Research provider grant separately with `kit_command account deny alice provider`. If a key was exposed, revoke it at its provider.

To explicitly enable paid inference, use account allow alice provider and serve --live /absolute/private/model.env. On the independent host, this makes the profile available. In Permissions, grant access separately to each app. A key saved through Model takes priority over the command-line file. Saved keys are plaintext files in the local data directory. Revoke access before changing credentials or providers. Changing workspaces clears both model and component permissions. DSH uses the supplied file directly for both bindings. Todo opens a separate live workspace. Research requires user consent. Only use content approved for transmission to the configured provider. Keep this file outside the kit and profiles with mode 0600.

```ini
LLM_PROVIDER=openai-compatible
LLM_BASE_URL=https://api.example.org/v1
LLM_API_PROTOCOL=openai-completions
LLM_MODEL=your-model-id
LLM_API_KEY=REPLACE_LOCALLY
LLM_TOOL_CALLING=true
LLM_STREAM=true
```

## Optional Pi runtime

The default independent host runs offline without Pi. Use a separate trusted test profile. After installing both current apps, run the following from the delivery directory with the same shell variables as above. The npm step downloads the locked third-party packages unless cached. Review their licenses before use. Repeat for each new installation generation.

```sh
generation=$(node -p 'require(process.argv[1]).generation' "$profile/current.json")
runtime="$profile/$generation"
npm ci --prefix "$runtime/pi" --ignore-scripts --no-audit --no-fund
node --test "$runtime/pi/"*.test.mjs
AASP_TRANSPORT=pi-ai AASP_EXECUTOR=pi-agent-core kit_command serve
```

Stop the host and run `kit_command serve` without those variables to return to the lightweight kernel. Invalid selections fail at startup. The optional adapters use pi-ai and pi-agent-core 1.10.0. No Pi dependencies ship in the default installation.

## Reproduce checks

In the source tree, `python3 -B test_delivery.py` runs archive checks only. After building, run `python3 -B test_delivery.py --assembled` in the generated delivery directory to check the catalog, installation and recovery. Run bash smoke.sh independent or bash smoke.sh dsh for clean installs. Run python3 -B serve_test.py with both hosts available to test lock inheritance. Browser tests require Playwright resolvable by Node and Microsoft Edge. Reserve ports 34941–34951 and ephemeral loopback ports.

```bash
python3 -B accept.py independent
python3 -B accept.py dsh
```

Adding --live /absolute/private/model.env to accept.py sends synthetic tasks and a bundled sample for paid inference. Live tests require --latest and provider authorization. Compatibility fixtures are tested separately.

To measure memory, install both applications on the independent host. Set GEN to the absolute active generation directory under the profile, using the generation returned by status. The benchmark uses a separate temporary profile. Save its printed private path locally. Reuse only a synthetic benchmark profile as PRIOR.

```bash
GEN="$GEN" NATURAL_GC=1 FIXED_BLOCKS=1 bash soak.sh
GEN="$GEN" NATURAL_GC=1 PRIOR="$synthetic_profile" FIXED_BLOCKS=400 bash soak.sh
```

The first run builds history. The second uses a new process and two synthetic accounts. Inspect metrics.json and memory.ndjson privately. The smoke and memory tools leave temporary directories for inspection. Remove only your own disposable test profiles after review.

## Access and sign-in

Research Workspace 0.1.0-rc.9 can receive access revisions on a single authenticated response from the DSH adapter. The independent host continues polling. No account code is retained for automatic login. If access ends, sign in explicitly and check your work before submitting it.

On first launch, read the DSH Web **Preview Notice** if it appears. Select **Continue** before opening **Applications** in the sidebar. The notice blocks clicks even when the sidebar is visible. If a provider setup prompt appears, choose **Configure later** for the offline demo.

If the DSH sidebar is slow, open the path `/aasp` on the same local server in the browser profile where you already signed in. A new profile must complete owner login first. Never share the launch URL or copy its query into the directory path.

If Research locks while you are editing a report, keep the tab open. Reconnect and sign in with the same account. When the workspace matches, the editor restores the unsaved text and selected sources from page memory. Check the version before saving. If the version or source revision changed, copy the text before discarding the old draft. Reloading, closing the tab, explicit logout or switching accounts loses unsaved changes. Save important work explicitly.

Todo now reports interrupted replies and recorded effects separately. Check the task list before taking further action. A saved proposal still needs your approval. The app never automatically resubmits an interrupted request.

## Journal recovery

Todo retries a transient journal read twice after a turn, after 250 ms and 750 ms. It never resends the request. If verification still fails, use the manual check before submitting anything again. Start with a fresh profile for this catalog. The installer pins profiles to a catalog digest. Keep the previous kit and profile together for recovery.

## Installer checks

The installer compares declared projections with the resolved application exports and reads each initial projection. Lifecycle differences from the trusted baseline stop automatic selection with RETENTION_REVIEW. Review changes outside the kit. Unique base permission labels compare as an unordered set. Agent modes and other policy fields remain strict. Use the default checks above. Only a separate compatibility build with historical fixtures and compatibilityTests enabled includes regress.py and roundtrip.py. NO_CHANGE verifies that the current catalog has no upgrade.

For macOS browser tests, keep the login user's HOME unchanged. Isolate test data using disposable browser contexts, AASP_HOME and DSH_HOME. Never redirect the browser's HOME to a scratch directory.

[Try a shared edit](https://github.com/aasp-project/aasp-todo) · [Feedback](https://github.com/aasp-project/aasp/blob/main/docs/feedback.md)

## Sessions in the local demo

Use a fresh DSH Web profile. The delivery kit disables the optional projection cache only in the private profile it creates. This trades cached session summaries for lower retained memory. Stored logs and application snapshots remain separate. Manual plugin installation leaves DSH settings unchanged.

The binding uses the experimental plugin record API in DSH 0.3.0-rc.2. The DSH CLI must resolve its own matching session store. AASP projections can be rebuilt from these records with the app installed. Other readers can skip them. Use application snapshots for durable recovery. A DSH format migration may drop plugin records. This release does not rewrite old logs with unrecognized required events.

## Build inputs

The repository excludes binary archives. Assemble from the preview root with fetch.py and build.py. The default install uses only the assembled kit. The DSH Web route additionally needs the installed CLI, pnpm 11.28.5 and access to Zod 4.6.6 through its package manager. DSH may fetch packages. Use an isolated profile. Browser checks use Playwright and Edge separately.
