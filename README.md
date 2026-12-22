<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/aasp-lockup-dark.svg">
  <img src="brand/aasp-lockup-light.svg" width="112" alt="AASP">
</picture>

# Application Delivery Kit

0.1.0-rc.10 · [简体中文](README.zh-CN.md)

Run Todo and Research Workspace on your own machine. Start with the independent host, then try the same applications in DSH Web using a separate profile.

![Choose apps Catalog → Install into Profile → Open in Browser](brand/guide.svg)

[Install](#install-and-run) · [Model access](#verify-model-access) · [Recovery](#journal-recovery) · [See the workflow](https://github.com/aasp-project/aasp/blob/main/docs/tour.md)

> [Preview files](https://github.com/aasp-project/aasp/releases/tag/preview-0.1.0) · Choose `AASP-Public-Preview-0.1.0.zip` under release assets. Verify its SHA-256 before extracting. GitHub’s automatic source ZIP omits the assembled kit.

On first launch, open Todo from **Applications**. The library lists the running apps and their workspaces. In the default offline setup, the model is off.

## What happens when you install?

Think of the **catalog** as the list of application versions and adapters that belong together. The installer checks that set, prepares a working copy and checks it before switching the active selection. Your **profile** holds local settings and workspace data. Keep it private.

- **Try both apps offline.** Start with the independent host and a fresh private profile in the extracted preview.
- **Use DSH Web.** Check that your DSH installation works first. Give this host a separate profile.
- **Inspect the installer.** Compare [delivery.py](delivery.py) in the source checkout with the catalog in the assembled kit.

### From installation to runtime

The installer prepares a profile. At runtime the host connects clients to application instances and manages their lifetimes. To compare hosts, repeat the same edit in each profile and compare the result. Separate profiles keep separate data.

[Explore the AASP architecture](https://github.com/aasp-project/aasp/blob/main/brand/overview.svg)

## Your first session

From the verified preview, open `dist/delivery`. Follow **Install and run** below. Save the profile location privately. Open the printed link on the same machine. Try a sample task before configuring a model.

**Two things worth keeping separate.** Rolling back an application selection changes which version runs. Restoring a backup changes the data you have. Stop the host before making a backup and keep the matching kit. Never point a second host at the first host's live profile.

## Before installation

Each app archive pairs with an independent or DSH adapter. The layout and catalog are experimental.

[Attribution](DISTRIBUTION.md)

The source checkout includes the installer and runtime. The distribution adds app and adapter archives, the catalog, locked dependencies and checksums.

## Install and run

Use `kit_command install` in the example below for Todo 0.1.0-rc.15 and Research Workspace 0.1.0-rc.9. The optional --latest flag selects the same pair. Keep the launch URL private.

Tested on Apple silicon macOS with Python 3.9, Node 24.22.3, npm 11 and OpenSSL on PATH. The independent runtime and npm inputs are bundled. DSH requires a separate working dsh 0.3.0-rc.2 installation with its Web profile and plugin manager. Extract into a new directory. Verify the external ZIP checksum from a trusted source before using these files.

```bash
set -e
shasum -a 256 -c SHA256SUMS || exit 1
profile=$(mktemp -d) || exit 1
printf "%s\n" "$profile"
kit_command() {
  python3 -B delivery.py --home "$profile" --host independent "$@"
}
kit_command install
kit_command account create alice
kit_command verify
kit_command serve --port 34930
```

Keep the private launch URL and Research access code separate. The independent host consumes its sign-in link once. Treat the DSH link as private throughout its session. The Research code can be reused until rotated or disabled. Signing out ends only that session. Sessions expire after eight hours or on host shutdown.

Stop the host before running these commands against the current application. Run `kit_command account deny alice account` to suspend access, `kit_command account rotate alice` to invalidate the previous code and sessions, and `kit_command account allow alice account` to restore a suspended account. Store the new code privately when printed. Rotation preserves workspace data. The legacy compatibility fixture does not support rotation.

Stop with Ctrl+C. Keep the printed directory private. A temporary directory may be cleared by the OS. For ongoing use choose a new permanent private directory before installation. Use a different profile for each host.

## Verify model access

The first run uses local fixtures. Before enabling live mode, verify the provider, model and data to be sent. The profile can contain plaintext secrets.

## Journal recovery

Stop writes, preserve the profile and run `kit_command status`. Check the saved state before retrying. A rollback changes the selected version and cannot restore lost data.

[Operations manual](OPERATIONS.md) · Accounts, workspaces, model access, Pi, storage and recovery. [Distribution](DISTRIBUTION.md)

---


Code · [MIT](https://github.com/aasp-project/aasp/blob/main/LICENSES/MIT.txt)　Documentation · [CC BY 4.0](https://github.com/aasp-project/aasp/blob/main/LICENSES/CC-BY-4.0.txt)

Related SDK · [@aasp/application](https://www.npmjs.com/package/@aasp/application)
