# Releasing

1. Put the same version in `package.json`, `package-lock.json`, `plugins/live-voice/plugin.yaml` and `plugins/live-voice/dashboard/manifest.json`.
2. In [CHANGELOG.md](../CHANGELOG.md), move `Unreleased` into a section for the version. That section becomes the text of the GitHub release.
3. Run the checks:

   ```sh
   npm ci
   npm run verify
   npm run check:hermes-compatibility   # needs Docker
   npm audit --audit-level=moderate
   ```

   The compatibility check runs the plugin inside the oldest supported Hermes. For the newest one, set `HERMES_COMPATIBILITY_IMAGE` and `HERMES_COMPATIBILITY_EXPECTED_VERSION`.

4. If a voice provider changed, try it for real: see [Test with a real voice](../CONTRIBUTING.md#test-with-a-real-voice). Say in the changelog what wasn't tested.
5. Merge into `main`, then tag that commit:

   ```sh
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```

   The tag starts [release.yml](../.github/workflows/release.yml). It runs the checks again, creates the GitHub release, and waits for approval in the `npm` environment before it publishes. Prereleases go to npm's `next` tag, everything else to `latest`. There is no npm token: npm trusts that workflow and environment.

6. Update the entry in the [Hermes plugin catalog](https://github.com/NousResearch/hermes-agent/tree/main/plugin-catalog) with the new commit and version.

## If a release fails halfway

Tags and releases can't be changed once they exist. If only the workflow was wrong, fix it on `main` and run it again for the same tag:

```sh
gh workflow run release.yml --ref main -f release_tag=vX.Y.Z
```

If the code was wrong, publish a new version.
