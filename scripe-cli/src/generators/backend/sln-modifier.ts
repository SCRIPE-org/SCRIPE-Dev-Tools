/**
 * SLN File Modifier
 *
 * Programmatically adds new projects and solution folders to the
 * Visual Studio .sln file, matching the existing GUID and nesting patterns.
 */

import { readFile } from "../../utils/file-ops.js";
import { writeFileSync } from "fs";
import {
      solutionFolderGuid,
      domainProjectGuid,
      applicationProjectGuid,
      infrastructureProjectGuid,
      testsProjectGuid,
      SLN_GUIDS,
} from "../../utils/guid.js";

export interface SlnProject {
      name: string;
      relativePath: string;
      guid: string;
      typeGuid: string;
}

/**
 * Add a new module (4 projects + solution folder) to the .sln file.
 */
export function addModuleToSln(slnPath: string, moduleName: string): void {
      let content = readFile(slnPath);

      if (slnPath.endsWith(".slnx")) {
            if (content.includes(`"/src/Modules/${moduleName}/"`) || content.includes(`"${moduleName}.Domain.csproj"`)) {
                  return; // Already in .slnx
            }

            const moduleFolderBlock =
                  `  <Folder Name="/src/Modules/${moduleName}/">\r\n` +
                  `    <Project Path="src/Modules/${moduleName}/${moduleName}.Application/${moduleName}.Application.csproj" />\r\n` +
                  `    <Project Path="src/Modules/${moduleName}/${moduleName}.Domain/${moduleName}.Domain.csproj" />\r\n` +
                  `    <Project Path="src/Modules/${moduleName}/${moduleName}.Infrastructure/${moduleName}.Infrastructure.csproj" />\r\n` +
                  `  </Folder>\r\n`;

            const testProjectEntry =
                  `    <Project Path="tests/${moduleName}.Application.Tests/${moduleName}.Application.Tests.csproj" />\r\n`;

            const testsFolderIdx = content.indexOf('<Folder Name="/tests/">');
            if (testsFolderIdx !== -1) {
                  content =
                        content.slice(0, testsFolderIdx) +
                        moduleFolderBlock +
                        content.slice(testsFolderIdx);

                  const updatedTestsFolderIdx = content.indexOf('<Folder Name="/tests/">');
                  const closingTestsFolderIdx = content.indexOf("</Folder>", updatedTestsFolderIdx);
                  if (closingTestsFolderIdx !== -1) {
                        content =
                              content.slice(0, closingTestsFolderIdx) +
                              testProjectEntry +
                              content.slice(closingTestsFolderIdx);
                  }
            } else {
                  const closingSolutionIdx = content.indexOf("</Solution>");
                  if (closingSolutionIdx !== -1) {
                        content =
                              content.slice(0, closingSolutionIdx) +
                              moduleFolderBlock +
                              content.slice(closingSolutionIdx);
                  }
            }

            writeFileSync(slnPath, content, "utf-8");
            return;
      }

      const folderGuid = solutionFolderGuid(moduleName);
      const domainGuid = domainProjectGuid(moduleName);
      const appGuid = applicationProjectGuid(moduleName);
      const infraGuid = infrastructureProjectGuid(moduleName);
      const testsGuid = testsProjectGuid(moduleName);

      // Check if already added
      if (content.includes(`"${moduleName}"`)) {
            return; // Already in .sln
      }

      // 1. Add solution folder for the module (under Modules folder)
      const solutionFolderEntry = `Project("{${SLN_GUIDS.solutionFolder}}") = "${moduleName}", "${moduleName}", "{${folderGuid}}"\r\nEndProject\r\n`;

      // 2. Add the 4 project entries (3 main + 1 test)
      const domainEntry = `Project("{${SLN_GUIDS.csharpProject}}") = "${moduleName}.Domain", "src\\Modules\\${moduleName}\\${moduleName}.Domain\\${moduleName}.Domain.csproj", "{${domainGuid}}"\r\nEndProject\r\n`;
      const appEntry = `Project("{${SLN_GUIDS.csharpProject}}") = "${moduleName}.Application", "src\\Modules\\${moduleName}\\${moduleName}.Application\\${moduleName}.Application.csproj", "{${appGuid}}"\r\nEndProject\r\n`;
      const infraEntry = `Project("{${SLN_GUIDS.csharpProject}}") = "${moduleName}.Infrastructure", "src\\Modules\\${moduleName}\\${moduleName}.Infrastructure\\${moduleName}.Infrastructure.csproj", "{${infraGuid}}"\r\nEndProject\r\n`;
      const testsEntry = `Project("{${SLN_GUIDS.csharpProject}}") = "${moduleName}.Application.Tests", "tests\\${moduleName}.Application.Tests\\${moduleName}.Application.Tests.csproj", "{${testsGuid}}"\r\nEndProject\r\n`;

      // Insert project entries before "Global" section
      const globalIdx = content.indexOf("Global\r\n");
      if (globalIdx === -1) {
            throw new Error("Could not find 'Global' section in .sln file");
      }

      const projectBlock =
            `\r\n# ${moduleName} Module\r\n` +
            solutionFolderEntry +
            domainEntry +
            appEntry +
            infraEntry +
            testsEntry;

      content =
            content.slice(0, globalIdx) +
            projectBlock +
            "\r\n" +
            content.slice(globalIdx);

      // 3. Add build configurations for all 4 projects
      const configEntries = [domainGuid, appGuid, infraGuid, testsGuid]
            .map(
                  (guid) =>
                        `\t\t{${guid}}.Debug|Any CPU.ActiveCfg = Debug|Any CPU\r\n` +
                        `\t\t{${guid}}.Debug|Any CPU.Build.0 = Debug|Any CPU\r\n` +
                        `\t\t{${guid}}.Release|Any CPU.ActiveCfg = Release|Any CPU\r\n` +
                        `\t\t{${guid}}.Release|Any CPU.Build.0 = Release|Any CPU`
            )
            .join("\r\n");

      // Insert before EndGlobalSection in ProjectConfigurationPlatforms
      const configEndMarker = "\tEndGlobalSection\r\n\tGlobalSection(SolutionProperties)";
      const configIdx = content.indexOf(configEndMarker);
      if (configIdx !== -1) {
            content =
                  content.slice(0, configIdx) +
                  configEntries +
                  "\r\n" +
                  content.slice(configIdx);
      }

      // 4. Add nesting: solution folder under Modules, main projects under solution folder, test project under Tests folder
      const nestingEntries =
            `\t\t{${folderGuid}} = {${SLN_GUIDS.modulesSolutionFolder}}\r\n` +
            `\t\t{${domainGuid}} = {${folderGuid}}\r\n` +
            `\t\t{${appGuid}} = {${folderGuid}}\r\n` +
            `\t\t{${infraGuid}} = {${folderGuid}}\r\n` +
            `\t\t{${testsGuid}} = {${SLN_GUIDS.testsSolutionFolder}}`;

      // Insert into NestedProjects section (NOT ExtensibilityGlobals)
      const nestedProjectsMarker = "GlobalSection(NestedProjects) = preSolution";
      const nestedIdx = content.indexOf(nestedProjectsMarker);
      if (nestedIdx !== -1) {
            // Find the EndGlobalSection that closes NestedProjects
            const nestedEndIdx = content.indexOf("\tEndGlobalSection", nestedIdx);
            if (nestedEndIdx !== -1) {
                  content =
                        content.slice(0, nestedEndIdx) +
                        nestingEntries +
                        "\r\n" +
                        content.slice(nestedEndIdx);
            }
      }

      writeFileSync(slnPath, content, "utf-8");
}
