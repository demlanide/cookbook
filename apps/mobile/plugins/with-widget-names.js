// Widget names and descriptions in the gallery, in every language: xx.lproj/Localizable.strings in the
// widget extension, filled from the app's own catalogs (src/i18n/locales).
// List this plugin BEFORE expo-widgets, for the same reason as with-widget-logo.
const { withXcodeProject } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const TARGET = 'ExpoWidgetsTarget';

function addFolder(project, targetUuid, name) {
  const objects = project.hash.project.objects;
  const refs = project.pbxFileReferenceSection();
  const filePath = `${TARGET}/${name}`;
  if (Object.values(refs).some((r) => typeof r === 'object' && String(r.path).replace(/"/g, '') === filePath)) return;
  const fileRef = project.generateUuid();
  refs[fileRef] = {
    isa: 'PBXFileReference',
    lastKnownFileType: 'folder',
    name: `"${name}"`,
    path: `"${filePath}"`,
    sourceTree: 'SOURCE_ROOT',
  };
  refs[`${fileRef}_comment`] = name;
  const group = project.pbxGroupByName(TARGET);
  if (group) group.children.push({ value: fileRef, comment: name });
  const buildFile = project.generateUuid();
  objects.PBXBuildFile[buildFile] = { isa: 'PBXBuildFile', fileRef, fileRef_comment: name };
  objects.PBXBuildFile[`${buildFile}_comment`] = `${name} in Resources`;
  const phases = objects.PBXResourcesBuildPhase ?? {};
  let phase = project
    .pbxNativeTargetSection()
    [targetUuid].buildPhases.map((p) => phases[p.value])
    .find(Boolean);
  if (!phase) phase = project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetUuid).buildPhase;
  phase.files.push({ value: buildFile, comment: `${name} in Resources` });
}

module.exports = function withWidgetNames(config) {
  return withXcodeProject(config, (c) => {
    const i18n = path.join(c.modRequest.projectRoot, 'src/i18n');
    const texts = JSON.parse(fs.readFileSync(path.join(i18n, 'other-texts.json'), 'utf8'))['native: widgets'];
    const targets = c.modResults.pbxNativeTargetSection();
    const target = Object.keys(targets).find(
      (k) => !k.endsWith('_comment') && String(targets[k].name).replace(/"/g, '') === TARGET,
    );
    if (!target) throw new Error(`with-widget-names: no ${TARGET}; list this plugin before expo-widgets`);
    for (const file of ['en.json', ...fs.readdirSync(path.join(i18n, 'locales'))]) {
      const lang = file.replace('.json', '');
      const catalog = lang === 'en' ? {} : JSON.parse(fs.readFileSync(path.join(i18n, 'locales', file), 'utf8'));
      const folder = path.join(c.modRequest.platformProjectRoot, TARGET, `${lang}.lproj`);
      fs.mkdirSync(folder, { recursive: true });
      const lines = texts.map((x) => `${JSON.stringify(x)} = ${JSON.stringify(catalog[x] ?? x)};`);
      fs.writeFileSync(path.join(folder, 'Localizable.strings'), lines.join('\n') + '\n');
      addFolder(c.modResults, target, `${lang}.lproj`);
    }
    return c;
  });
};
