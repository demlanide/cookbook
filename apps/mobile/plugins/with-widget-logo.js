// Puts the logo into the iOS widgets' asset catalog, where widgets draw it with
// <Image assetName="Logo">. It is a template image (one color, letters cut out), so each widget
// colors it for light, dark and tinted home screens.
// List this plugin BEFORE expo-widgets: Xcode project mods run last to first, and the widget
// target has to exist by the time this one runs.
const { withXcodeProject } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const TARGET = 'ExpoWidgetsTarget';
const CATALOG = 'Assets.xcassets';
const info = { author: 'xcode', version: 1 };

function writeCatalog(iosRoot, logo) {
  const catalog = path.join(iosRoot, TARGET, CATALOG);
  const imageset = path.join(catalog, 'Logo.imageset');
  fs.mkdirSync(imageset, { recursive: true });
  fs.writeFileSync(path.join(catalog, 'Contents.json'), JSON.stringify({ info }, null, 2));
  fs.writeFileSync(
    path.join(imageset, 'Contents.json'),
    JSON.stringify(
      {
        images: [{ filename: 'logo.png', idiom: 'universal', scale: '3x' }],
        info,
        properties: { 'template-rendering-intent': 'template' },
      },
      null,
      2,
    ),
  );
  fs.copyFileSync(logo, path.join(imageset, 'logo.png'));
}

function linkCatalog(project) {
  const targets = project.pbxNativeTargetSection();
  const targetUuid = Object.keys(targets).find(
    (k) => !k.endsWith('_comment') && String(targets[k].name).replace(/"/g, '') === TARGET,
  );
  if (!targetUuid) throw new Error(`with-widget-logo: no ${TARGET}; list this plugin before expo-widgets`);
  const objects = project.hash.project.objects;
  const refs = project.pbxFileReferenceSection();
  const filePath = `${TARGET}/${CATALOG}`;
  if (Object.values(refs).some((r) => typeof r === 'object' && String(r.path).replace(/"/g, '') === filePath)) return;

  const fileRef = project.generateUuid();
  refs[fileRef] = {
    isa: 'PBXFileReference',
    lastKnownFileType: 'folder.assetcatalog',
    name: CATALOG,
    path: filePath,
    sourceTree: 'SOURCE_ROOT',
  };
  refs[`${fileRef}_comment`] = CATALOG;
  const group = project.pbxGroupByName(TARGET);
  if (group) group.children.push({ value: fileRef, comment: CATALOG });

  const buildFile = project.generateUuid();
  objects.PBXBuildFile[buildFile] = { isa: 'PBXBuildFile', fileRef, fileRef_comment: CATALOG };
  objects.PBXBuildFile[`${buildFile}_comment`] = `${CATALOG} in Resources`;

  const phases = objects.PBXResourcesBuildPhase ?? {};
  let phase = targets[targetUuid].buildPhases.map((p) => phases[p.value]).find(Boolean);
  if (!phase) {
    phase = project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetUuid).buildPhase;
  }
  phase.files.push({ value: buildFile, comment: `${CATALOG} in Resources` });
}

module.exports = function withWidgetLogo(config, { image }) {
  return withXcodeProject(config, (c) => {
    writeCatalog(c.modRequest.platformProjectRoot, path.resolve(c.modRequest.projectRoot, image));
    linkCatalog(c.modResults);
    return c;
  });
};
