/**
 * SCRIPE CLI — Mobile & Flutter Coach App Commands
 *
 * Provides dedicated tooling for SCRIPE-Coach-App (Flutter, BLoC, Drift SQLite):
 * - scripe mobile check
 * - scripe new-bloc <feature> [blocName]
 * - scripe new-screen <feature> [screenName] [--with-bloc] [--with-repository]
 */

import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { loadConfig } from "../config/scripe-config.js";
import { executeWithTelemetry } from "../ui/index.js";
import { log } from "../utils/logger.js";
import { toSnakeCase, toPascalCase } from "../utils/naming.js";

export interface MobileCheckOptions {
  analyzeOnly?: boolean;
  testsOnly?: boolean;
}

export interface NewBlocOptions {
  dryRun?: boolean;
}

export interface NewScreenOptions {
  dryRun?: boolean;
  withBloc?: boolean;
  withRepository?: boolean;
}

/**
 * Run comprehensive health and static analysis checks on SCRIPE-Coach-App
 */
export async function mobileCheckCommand(opts: MobileCheckOptions = {}): Promise<void> {
  const config = loadConfig();
  const mobileRoot = config.paths.mobile.root;

  if (!existsSync(mobileRoot)) {
    log.error(`Mobile project root not found at: ${mobileRoot}`);
    process.exit(1);
  }

  log.header("SCRIPE Coach App (Flutter) Quality Gate");
  let hasError = false;

  // 1. Flutter Analyze
  if (!opts.testsOnly) {
    const analyzeRes = await executeWithTelemetry({
      title: "Flutter Static Analysis (Linter & Types)",
      command: "flutter",
      args: ["analyze", "--no-fatal-infos"],
      mode: "generic",
      cwd: mobileRoot,
    });
    if (!analyzeRes.ok) hasError = true;
  }

  // 2. Flutter Unit & Widget Tests
  if (!opts.analyzeOnly) {
    const testRes = await executeWithTelemetry({
      title: "Flutter Unit & BLoC Test Suites",
      command: "flutter",
      args: ["test"],
      mode: "generic",
      cwd: mobileRoot,
    });
    if (!testRes.ok) hasError = true;
  }

  log.blank();
  if (hasError) {
    log.error("Mobile quality gate detected errors in SCRIPE-Coach-App.");
    process.exit(1);
  } else {
    log.success("Mobile quality gate PASSED (0 analyzer errors, tests passing).");
  }
}

/**
 * Generate a new BLoC triad (event, state, bloc) adhering to SCRIPE Coach App architecture
 */
export async function newBlocCommand(
  feature: string,
  blocName: string,
  opts: NewBlocOptions = {}
): Promise<{ filesCreated: string[] }> {
  const config = loadConfig();
  const mobileRoot = config.paths.mobile.root;
  const featureSnake = toSnakeCase(feature);
  const blocSnake = toSnakeCase(blocName.replace(/Bloc$/i, ""));
  const blocPascal = toPascalCase(blocName.replace(/Bloc$/i, "")) + "Bloc";
  const eventPascal = toPascalCase(blocName.replace(/Bloc$/i, "")) + "Event";
  const statePascal = toPascalCase(blocName.replace(/Bloc$/i, "")) + "State";

  const targetDir = join(mobileRoot, "lib", "features", featureSnake, "presentation", "blocs");
  const filesCreated: string[] = [];
  const blocFilePath = join(targetDir, `${blocSnake}_bloc.dart`);

  const blocContent = `import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:scripe_coach/core/auth/safe_bloc.dart';

// ── Events ──────────────────────────────────────────────────────────

/// Base event class for [${blocPascal}].
sealed class ${eventPascal} extends Equatable {
  const ${eventPascal}();

  @override
  List<Object?> get props => const [];
}

/// Initial load event for [${blocPascal}].
final class ${toPascalCase(blocSnake)}Started extends ${eventPascal} {
  const ${toPascalCase(blocSnake)}Started();
}

/// Refresh event for [${blocPascal}].
final class ${toPascalCase(blocSnake)}Refreshed extends ${eventPascal} {
  const ${toPascalCase(blocSnake)}Refreshed();
}

// ── State ───────────────────────────────────────────────────────────

enum ${toPascalCase(blocSnake)}Status { initial, loading, success, failure }

/// State object for [${blocPascal}].
final class ${statePascal} extends Equatable {
  const ${statePascal}({
    this.status = ${toPascalCase(blocSnake)}Status.initial,
    this.errorMessage,
  });

  final ${toPascalCase(blocSnake)}Status status;
  final String? errorMessage;

  ${statePascal} copyWith({
    ${toPascalCase(blocSnake)}Status? status,
    String? errorMessage,
  }) {
    return ${statePascal}(
      status: status ?? this.status,
      errorMessage: errorMessage ?? this.errorMessage,
    );
  }

  @override
  List<Object?> get props => [status, errorMessage];
}

// ── BLoC Implementation ─────────────────────────────────────────────

/// [${blocPascal}] manages presentation state for ${feature} ${blocName}.
/// Inherits from [SafeBloc] to ensure automatic cleanup and tenant safety.
class ${blocPascal} extends SafeBloc<${eventPascal}, ${statePascal}> {
  ${blocPascal}() : super(const ${statePascal}()) {
    on<${toPascalCase(blocSnake)}Started>(_onStarted);
    on<${toPascalCase(blocSnake)}Refreshed>(_onRefreshed);
  }

  Future<void> _onStarted(
    ${toPascalCase(blocSnake)}Started event,
    Emitter<${statePascal}> emit,
  ) async {
    emit(state.copyWith(status: ${toPascalCase(blocSnake)}Status.loading));
    try {
      // Perform initial load logic via injected repository
      emit(state.copyWith(status: ${toPascalCase(blocSnake)}Status.success));
    } catch (e) {
      emit(state.copyWith(
        status: ${toPascalCase(blocSnake)}Status.failure,
        errorMessage: e.toString(),
      ));
    }
  }

  Future<void> _onRefreshed(
    ${toPascalCase(blocSnake)}Refreshed event,
    Emitter<${statePascal}> emit,
  ) async {
    emit(state.copyWith(status: ${toPascalCase(blocSnake)}Status.loading));
    try {
      // Perform refresh logic
      emit(state.copyWith(status: ${toPascalCase(blocSnake)}Status.success));
    } catch (e) {
      emit(state.copyWith(
        status: ${toPascalCase(blocSnake)}Status.failure,
        errorMessage: e.toString(),
      ));
    }
  }
}
`;

  log.header(`Scaffolding BLoC: ${blocPascal}`);
  if (opts.dryRun) {
    log.info(`[DRY-RUN] Would create: ${blocFilePath}`);
    filesCreated.push(blocFilePath);
    return { filesCreated };
  }

  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  writeFileSync(blocFilePath, blocContent, "utf-8");
  log.created(`${blocSnake}_bloc.dart`);
  filesCreated.push(blocFilePath);
  return { filesCreated };
}

/**
 * Generate a new Flutter Screen & Body widget adhering to SCRIPE Coach App architecture
 */
export async function newScreenCommand(
  feature: string,
  screenName: string,
  opts: NewScreenOptions = {}
): Promise<{ filesCreated: string[] }> {
  const config = loadConfig();
  const mobileRoot = config.paths.mobile.root;
  const featureSnake = toSnakeCase(feature);
  const screenSnake = toSnakeCase(screenName.replace(/(View|Screen)$/i, ""));
  const screenPascal = toPascalCase(screenName.replace(/(View|Screen)$/i, "")) + "View";
  const bodyPascal = screenPascal + "Body";

  const viewsDir = join(mobileRoot, "lib", "features", featureSnake, "presentation", "views");
  const widgetsDir = join(viewsDir, "widgets");
  const filesCreated: string[] = [];

  const viewFilePath = join(viewsDir, `${screenSnake}_view.dart`);
  const bodyFilePath = join(widgetsDir, `${screenSnake}_view_body.dart`);

  // Screen wrapper file
  const viewContent = `import 'package:flutter/material.dart';
import 'package:scripe_coach/features/${featureSnake}/presentation/views/widgets/${screenSnake}_view_body.dart';

/// Top-level view for ${screenPascal}.
/// Acts as a thin composition layer that wires BLoC state to [${bodyPascal}].
class ${screenPascal} extends StatelessWidget {
  const ${screenPascal}({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: SafeArea(
        child: ${bodyPascal}(),
      ),
    );
  }
}
`;

  // Body widget file
  const bodyContent = `import 'package:flutter/material.dart';

/// Presentation body for [${screenPascal}].
/// Kept as a pure function of its parameters to ensure direct testability without BLoC mocks.
class ${bodyPascal} extends StatelessWidget {
  const ${bodyPascal}({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Padding(
      padding: const EdgeInsets.all(16.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${toPascalCase(screenSnake)}',
            style: theme.textTheme.headlineMedium?.copyWith(
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: 16),
          const Expanded(
            child: Center(
              child: Text('Content for ${toPascalCase(screenSnake)}'),
            ),
          ),
        ],
      ),
    );
  }
}
`;

  log.header(`Scaffolding Mobile Screen: ${screenPascal}`);
  if (opts.dryRun) {
    log.info(`[DRY-RUN] Would create: ${viewFilePath}`);
    log.info(`[DRY-RUN] Would create: ${bodyFilePath}`);
    filesCreated.push(viewFilePath, bodyFilePath);
  } else {
    if (!existsSync(widgetsDir)) {
      mkdirSync(widgetsDir, { recursive: true });
    }
    writeFileSync(viewFilePath, viewContent, "utf-8");
    log.created(`${screenSnake}_view.dart`);
    filesCreated.push(viewFilePath);

    writeFileSync(bodyFilePath, bodyContent, "utf-8");
    log.created(`widgets/${screenSnake}_view_body.dart`);
    filesCreated.push(bodyFilePath);
  }

  if (opts.withBloc) {
    const blocRes = await newBlocCommand(feature, screenSnake, { dryRun: opts.dryRun });
    filesCreated.push(...blocRes.filesCreated);
  }

  if (opts.withRepository) {
    const repoDir = join(mobileRoot, "lib", "features", featureSnake, "data", "repositories");
    const repoFilePath = join(repoDir, `${screenSnake}_repository.dart`);
    const repoPascal = `${toPascalCase(screenSnake)}Repository`;
    const repoContent = `/// Offline-first repository for ${toPascalCase(screenSnake)}.
/// Coordinates local SQLite/Drift persistence with remote API synchronization.
class ${repoPascal} {
  const ${repoPascal}();
}
`;
    if (opts.dryRun) {
      log.info(`[DRY-RUN] Would create: ${repoFilePath}`);
      filesCreated.push(repoFilePath);
    } else {
      if (!existsSync(repoDir)) {
        mkdirSync(repoDir, { recursive: true });
      }
      writeFileSync(repoFilePath, repoContent, "utf-8");
      log.created(`data/repositories/${screenSnake}_repository.dart`);
      filesCreated.push(repoFilePath);
    }
  }

  return { filesCreated };
}
