# Releasing RAP Lens

Releases are made by the maintainer, not by CI. CI builds and checks every
pull request and every commit on `main`; publishing is a deliberate manual
step.

## 1. Prepare the release pull request

1. Set the new version in `package.json`, in every
   `packages/*/package.json`, in
   `clients/eclipse/plugin/META-INF/MANIFEST.MF` (`x.y.z.qualifier`),
   `clients/eclipse/feature/feature.xml` (`x.y.z.qualifier`) and the four
   `pom.xml` files of `clients/eclipse` (`x.y.z-SNAPSHOT`; the modules name
   it as the version of their parent). Run `npm install` to update
   `package-lock.json`. `npm run check` fails if the versions differ.
2. In `CHANGELOG.md`, rename "Unreleased" to the version with the date and
   start a new, empty "Unreleased" section.
3. Merge the pull request when CI is green.

## 2. Test the build that will be released

1. Download the artifact `rap-lens-eclipse-site` of the CI run on `main`.
2. Install it into a clean Eclipse with ADT: Help > Install New Software >
   Add > Archive.
3. Run the checks of "End-to-end test of the Eclipse client" in
   [ARCHITECTURE.md](../ARCHITECTURE.md): markers on unsaved edits, the flow
   map with linked handlers, navigation into the BDEF and the class.

Nothing is released that has not passed this test on a real system.

## 3. Tag and publish

1. Tag the tested commit: `git tag vX.Y.Z && git push origin vX.Y.Z`.
2. Create a GitHub release for the tag with the changelog section as text
   and the update site as a zip file. This zip is what "Install New
   Software > Archive" takes.
3. Publish the update site at a stable URL. The Eclipse Marketplace needs a
   p2 repository that is served unpacked over HTTPS, not a zip file. The
   content is the folder `clients/eclipse/site/target/repository`, which is
   also the content of the CI artifact.

## 4. Eclipse Marketplace listing

The listing is created once at https://marketplace.eclipse.org (Add
Content > Solutions Listing) and gets a new solution version per release.

| Field              | Value                                                 |
| ------------------ | ----------------------------------------------------- |
| Update site URL    | the URL of step 3                                     |
| Feature ID         | `io.github.nexform.raplens.feature`                   |
| Minimum Eclipse    | 2026-06 (4.40)                                        |
| Java               | 21 or later                                           |
| License            | MIT                                                   |
| Project URL        | https://github.com/Nexform/rap-lens                   |
| Screenshot         | `docs/images/flow-map.png`                            |

Notes for the listing text:

- RAP Lens needs ABAP Development Tools, which the user installs from SAP.
  RAP Lens does not contain or redistribute ADT.
- The Node.js runtime comes from the "Node.js embedder" of Wild Web
  Developer. The update site refers to its repository, so the installer
  finds it by itself when "Contact all update sites" is switched on.
- The bundles are not signed. Eclipse asks the user to trust unsigned
  content during the installation.
- RAP Lens is not affiliated with SAP.

## 5. After the release

- Install from the public update site URL into a clean Eclipse once more.
- Close the milestone and answer the issues that the release fixes.
