# Releasing RAP Lens

Releases are made by the maintainer. CI builds and checks every pull
request and every commit on `main`. Publishing is the workflow `release`,
which only the maintainer starts and which waits for the maintainer's
approval before anything becomes public.

What a release publishes:

- The update site at `https://nexform.github.io/rap-lens/updates/`, on
  GitHub Pages. It always holds the latest release.
- A GitHub release with the changelog section and the same update site as
  `rap-lens-eclipse-site-x.y.z.zip`, for machines that cannot reach the
  address above and for going back to an older version.
- On the same GitHub release, the VS Code extension as
  `rap-lens-vscode-x.y.z.vsix`. After the maintainer has tested it and
  approved the environment `vscode-marketplaces`, the workflow publishes
  this file to the Visual Studio Marketplace and to Open VSX.
- The GitHub Action: `uses: Nexform/rap-lens@v0` runs `action.yml` at the
  tag `v0`, which the workflow moves to the release. `@vx.y.z` stays on one
  release.

The release notes end with the SHA-256 of both files.

## Once, before the first release

1. The repository is public: GitHub Pages needs that on the free plan.
2. Settings > Pages > Build and deployment > Source: "GitHub Actions".
3. Settings > Environments > `github-pages`: add the maintainer as
   required reviewer. The job that publishes waits for this approval. If
   the environment is not listed yet, create it with exactly this name
   before the first run: an environment that the workflow creates itself
   has no reviewer, and the run would publish without waiting. Leave the
   deployment branches at the default branch.
4. In the security settings of the repository, enable "Private
   vulnerability reporting"; SECURITY.md points there.
5. The signing key, see "The signing key" below: create it, add it to the
   environment `release-signing`, and put its fingerprint into
   `release.yml` (`SIGNING_KEY_FINGERPRINT`), README.md and SECURITY.md.
6. Settings > Environments > New environment `vscode-marketplaces`: add the
   maintainer as required reviewer, and under deployment branches allow
   only `main`. Create it before the first run, as for `github-pages`: an
   environment that the workflow creates itself has no reviewer. It holds
   no secret.
7. Visual Studio Marketplace: at https://marketplace.visualstudio.com/manage
   the publisher has the ID `nexform-consulting`, the `publisher` of
   `clients/vscode/package.json`, and the name "Nexform Consulting", as in
   Eclipse. Under Trusted Publishing, create a policy: owner `Nexform`,
   repository `rap-lens`, workflow `release.yml`, environment
   `vscode-marketplaces`. The workflow then publishes with an OIDC token of
   GitHub; there is no personal access token.
8. Open VSX: sign in at https://open-vsx.org with GitHub, connect the
   Eclipse account on the profile page and sign the Open VSX Publisher
   Agreement there. Create the namespace `nexform-consulting` (Settings >
   Namespaces) and claim its ownership with an issue in
   EclipseFdn/open-vsx.org (done in #17565). Trusted publishing on Open VSX
   is registered per extension and only for one that exists, so the first
   version goes up once by hand: on open-vsx.org > Publish, upload the VSIX
   of the GitHub release (done for 0.2.0), and wait until Open VSX has
   reviewed and activated it. Then, under Settings > Trusted Publishers,
   register for the extension `rap-lens` with GitHub Actions the same
   repository, workflow and environment as on the Marketplace. No access
   token is needed.

## 1. Prepare the release pull request

1. Set the new version in `package.json`, in every
   `packages/*/package.json`, in `clients/vscode/package.json`, in
   `clients/eclipse/plugin/META-INF/MANIFEST.MF` (`x.y.z.qualifier`),
   `clients/eclipse/feature/feature.xml` (`x.y.z.qualifier`) and the four
   `pom.xml` files of `clients/eclipse` (`x.y.z-SNAPSHOT`; the modules name
   it as the version of their parent). Run `npm install` to update
   `package-lock.json`. `npm run check` fails if the versions differ.
2. In `CHANGELOG.md`, rename "Unreleased" to the version with the date and
   start a new, empty "Unreleased" section.
3. Merge the pull request when CI is green.

## 2. Tag, build and test

1. Tag the commit on `main`: `git tag vX.Y.Z && git push origin vX.Y.Z`.
2. Actions > release > Run workflow, from the branch `main`, with the tag
   as "ref" and "Publish" switched on. The run builds from the tag, signs
   the update site, checks that the plug-in and the feature carry valid
   signatures of the key in `SIGNING_KEY_FINGERPRINT`, packages the VS Code
   extension, checks what both contain, and creates a draft GitHub release
   with the zip file and the VSIX. Then it waits at the jobs `publish` and
   `publish-vscode`.
3. Download the zip file from the draft release and install it into a
   clean Eclipse with ADT: Help > Install New Software > Add > Archive.
   Eclipse asks whether to trust the key of Nexform Consulting: check that
   the fingerprint is the one in SECURITY.md before accepting.
4. Run the checks of "End-to-end test of the Eclipse client" in
   [ARCHITECTURE.md](../ARCHITECTURE.md): markers on unsaved edits, the flow
   map with linked handlers and only the behavior definition open,
   navigation into the BDEF, the class and a table.
5. Download the VSIX from the draft release and install it into VS Code
   with ABAP Development Tools for VS Code: Extensions > ... > Install from
   VSIX, after uninstalling any other RAP Lens. Run the checks of
   "End-to-end test of the VS Code client" in ARCHITECTURE.md.

Nothing is released that has not passed this test on a real system. If it
fails, reject the run, delete the draft release and the tag, fix, and start
again.

## 3. Publish

1. Approve the run ("Review deployments"), both environments:
   - `github-pages`, the job `publish`: it puts the build that was tested
     on GitHub Pages, checks that the update site answers, publishes the
     draft release and moves the tag `v0` of the GitHub Action to it.
   - `vscode-marketplaces`, the job `publish-vscode`: it publishes the VSIX
     of the draft, the file that was tested, to the Visual Studio
     Marketplace and to Open VSX. The Marketplace checks a new version
     before it appears, which can take a few minutes.
2. Install once more, this time from
   `https://nexform.github.io/rap-lens/updates/`, into a clean Eclipse.
3. Install RAP Lens from the Extensions view into VS Code once more.

If one of the two publications fails, run the failed job again: each job
publishes one build and does not depend on the other. In `publish-vscode` a
registry that already has the version is skipped, so running the job again
after the Marketplace has succeeded publishes only to Open VSX. GitHub runs
a job again up to 30 days after the run.

The workflow can be tried without publishing: run it with "Publish"
switched off, with a tag or a branch as "ref". Such a run signs with the
real key too, so its artifact can be installed to try the signature before
a release. A pull request that changes the workflow runs it as well, but
signs with a throwaway key and never sees the secret.

## The signing key

The plug-in and the feature are signed with a PGP key of Nexform
Consulting that is used for nothing else. The fingerprint is in
SECURITY.md.

Where the key is:

- Secret key and passphrase: the GitHub environment `release-signing`,
  secrets `RAP_LENS_PGP_SECRET_KEY` (the armored secret key) and
  `RAP_LENS_PGP_PASSPHRASE`. The environment allows only the branch
  `main`; the workflow uses it only in runs that the maintainer starts.
  Pull requests never see it.
- A backup of the secret key and its revocation certificate: offline,
  with the maintainer.
- The public key: https://keys.openpgp.org, and in the metadata of every
  signed update site.

Creating it (once):

```
gpg --quick-gen-key "Nexform Consulting (RAP Lens release signing) <greltel15@gmail.com>" rsa4096 sign 2y
gpg --list-secret-keys --with-fingerprint "RAP Lens release signing"
gpg --armor --output rap-lens-signing-secret.asc --export-secret-keys <fingerprint>
gpg --armor --output rap-lens-signing-public.asc --export <fingerprint>
```

On Windows, gpg comes with Gpg4win (`winget install --id GnuPG.Gpg4win -e`)
or with Git for Windows (Git Bash). Use `--output` rather than `>`:
Windows PowerShell 5.1 writes redirected output as UTF-16.

The key expires after two years. Before that, extend it with
`gpg --quick-set-expire <fingerprint> 2y`, then upload the public key to
keys.openpgp.org again and replace `RAP_LENS_PGP_SECRET_KEY` with a new
export of the secret key: the export carries the new expiry date.

If the secret key may have leaked: publish the revocation certificate on
keys.openpgp.org, create a new key, replace both secrets, update the
fingerprint in `release.yml`, README.md and SECURITY.md (say there that
the key was replaced), and release a new version.

## 4. Eclipse Marketplace listing

The listing is at https://marketplace.eclipse.org/content/rap-lens (node
7588871; the README's install button points to this node). It has one
solution version, because the update site holds only the latest release:
per release, edit that version and set its number to the new version; the
update site and the other fields stay. Check that the description still
matches what the release does.

| Field              | Value                                                 |
| ------------------ | ----------------------------------------------------- |
| Update site URL    | `https://nexform.github.io/rap-lens/updates/`         |
| Feature ID         | `io.github.nexform.raplens.feature`                   |
| Minimum Eclipse    | 2026-06 (4.40)                                        |
| Java               | 21 or later                                           |
| License            | MIT                                                   |
| Project URL        | https://github.com/Nexform/rap-lens                   |
| Screenshot         | `docs/images/flow-map.png`                            |

The plug-in jar contains `server/THIRD-PARTY-NOTICES.txt`, generated by
`npm run build`: the notices of the packages inside the language server
bundle. Check that it is there before publishing.

Notes for the listing text:

- RAP Lens needs ABAP Development Tools, which the user installs from SAP.
  RAP Lens does not contain or redistribute ADT.
- The Node.js runtime comes from the "Node.js embedder" of Wild Web
  Developer. The update site refers to its repository, so the installer
  finds it by itself when "Contact all update sites" is switched on.
- The plug-in and the feature are signed with the PGP key of Nexform
  Consulting. Eclipse asks once whether to trust the key; its fingerprint
  is in SECURITY.md.
- RAP Lens is not affiliated with SAP.

## 5. Visual Studio Marketplace and Open VSX listings

The listing page on both is `clients/vscode/README.md`, with the icon
`clients/vscode/images/icon.png`; its texts follow the Eclipse listing. The
image of the README is loaded from `main` on GitHub. `package.json` marks
the extension as a preview (`"preview": true`), turns off the questions
of the Marketplace (`"qna": false`) in favor of the GitHub issues, and
names the publisher `nexform-consulting`, whose name on the Marketplace is
"Nexform Consulting"; on Open VSX the namespace has the same ID. Check per
release that the README still matches what the release does.

## 6. After the release

- Set the solution version of the Marketplace listing to the new version
  (section 4), then install once from Help > Eclipse Marketplace into a
  clean Eclipse.
- Check the pages of the extension on the Visual Studio Marketplace and on
  Open VSX (section 5).
- Run a workflow with `uses: Nexform/rap-lens@v0` once: its log names the
  commit that `v0` points to.
- Close the milestone and answer the issues that the release fixes.
