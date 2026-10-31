/**
 * GUID Generator
 *
 * Generates deterministic GUIDs for .sln file entries.
 * Uses v5 UUIDs (namespace-based) so the same module name
 * always produces the same GUIDs -- making the .sln diffs clean.
 */

import { v5 as uuidv5 } from "uuid";

/** SCRIPE namespace UUID for deterministic generation */
const SCRIPE_NAMESPACE = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

/** Sub-namespaces for different GUID purposes */
const NAMESPACES = {
      /** Solution folder GUIDs */
      solutionFolder: uuidv5("solution-folder", SCRIPE_NAMESPACE),
      /** Domain project GUIDs */
      domainProject: uuidv5("domain-project", SCRIPE_NAMESPACE),
      /** Application project GUIDs */
      applicationProject: uuidv5("application-project", SCRIPE_NAMESPACE),
      /** Infrastructure project GUIDs */
      infrastructureProject: uuidv5("infrastructure-project", SCRIPE_NAMESPACE),
      /** Tests project GUIDs */
      testsProject: uuidv5("tests-project", SCRIPE_NAMESPACE),
};

/**
 * Generate a deterministic GUID for a solution folder.
 * Same module name → same GUID, always.
 */
export function solutionFolderGuid(moduleName: string): string {
      return uuidv5(moduleName, NAMESPACES.solutionFolder).toUpperCase();
}

/**
 * Generate a deterministic GUID for a Domain project.
 */
export function domainProjectGuid(moduleName: string): string {
      return uuidv5(moduleName, NAMESPACES.domainProject).toUpperCase();
}

/**
 * Generate a deterministic GUID for an Application project.
 */
export function applicationProjectGuid(moduleName: string): string {
      return uuidv5(moduleName, NAMESPACES.applicationProject).toUpperCase();
}

/**
 * Generate a deterministic GUID for an Infrastructure project.
 */
export function infrastructureProjectGuid(moduleName: string): string {
      return uuidv5(moduleName, NAMESPACES.infrastructureProject).toUpperCase();
}

/**
 * Generate a deterministic GUID for an Application Tests project.
 */
export function testsProjectGuid(moduleName: string): string {
      return uuidv5(moduleName, NAMESPACES.testsProject).toUpperCase();
}

/** Well-known GUIDs from the existing .sln */
export const SLN_GUIDS = {
      /** C# project type GUID */
      csharpProject: "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC",
      /** Solution folder type GUID */
      solutionFolder: "2150E333-8FDC-42A3-9474-1A3956D46DE8",
      /** Existing "Modules" solution folder GUID from SCRIPE-Backend.slnx */
      modulesSolutionFolder: "A1B2C3D4-0003-0000-0000-000000000003",
      /** Existing "src" solution folder */
      srcSolutionFolder: "A1B2C3D4-0001-0000-0000-000000000001",
      /** Existing "tests" solution folder GUID from SCRIPE-Backend.slnx */
      testsSolutionFolder: "0AB3BF05-4346-4AA6-1389-037BE0695223",
};
