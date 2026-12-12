# Oak authoring operations in Zed

Zed's public extension API does not provide Explorer context-menu contributions or VS Code-style input/quick-pick dialogs. The Oak Zed integration therefore exposes the existing Oak authoring cores through a small Node CLI. It can be invoked from a terminal or a standard Zed task; tasks run in Zed's integrated terminal and are not contextual menus.

Build the Oak Assistant TypeScript project, then call the CLI entry point directly:

```sh
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --list-entities /path/to/workspace /path/to/workspace/project/src/components
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --plan-component /path/to/workspace /path/to/workspace/project/src/components mobile/upsert virtual single webPc miniProgram
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --create-component /path/to/workspace /path/to/workspace/project/src/components mobile/upsert todo list webPc miniProgram
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --convert-config /path/to/project/src/pages/frontend/home/index.json
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --plan-platforms /path/to/project/src/utils/date.ts directory web mp
node /path/to/oak-assistant-new/dist/src/adapters/zed/authoring.js --convert-platforms /path/to/project/src/utils/date.ts directory web mp
```

`--list-entities` includes the virtual-component option and uses the same recursive Oak dependency scan as the VS Code wizard. Component creation accepts the relative component path, `virtual` or an entity name, `single` or `list`, then one or more platforms (`webPc`, `miniProgram`, `native`, `desktop`). Preview with `--plan-component` before using `--create-component`. Legacy config conversion writes `index.config.ts` and intentionally leaves `index.json` unchanged. Platform conversion uses the established conversion planner and supports `directory` or `flat` layout; preview first because applying a conversion can replace or remove files according to the core plan.

The component context is resolved from the selected `src/components` or `src/pages` directory, so a parent workspace containing multiple Oak projects is supported as long as the selected directory is inside the intended Oak project tree. The nearest Oak package is authoritative. Do not use the workspace root itself as the selection when it is outside the project's source tree.

Zed supports project tasks in `.zed/tasks.json`; they accept a command and argument array and expose variables such as `$ZED_FILE`, `$ZED_DIRNAME`, and `$ZED_WORKTREE_ROOT`. A project can use `createZedAuthoringTasks()` to generate starter task objects, then replace the sample component name, entity, and platform arguments with the desired values. Task arguments are explicit because Zed tasks do not provide the interactive VS Code QuickPick flow. The helper and CLI are implemented in `src/adapters/zed/authoring.ts`.

Authoring actions are not currently advertised as LSP code actions: creation requires multiple choices (name, entity/virtual, list/single, platforms), and conversion requires confirmation after preview. A Zed task's terminal output provides the plan/result without claiming an unsupported native menu or picker experience. Contextual LSP actions can be added separately for narrowly determined operations, such as offering config conversion only on a recognized legacy `index.json`, once confirmation and workspace-edit behavior have dedicated host tests.
