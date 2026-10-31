// ApplicationCommandType.PrimaryEntryPoint (discord.js). Discord refuses to delete
// it while the application has Activities (error 50240). Local constant so this
// file stays free of discord.js and trivially testable.
const PRIMARY_ENTRY_POINT = 4;

/**
 * Global commands the bridge should delete. It only registers guild commands,
 * so every global command is stale, except the Activities entry point.
 */
export function staleGlobalCommands(
  cmds: Array<{ id: string; name: string; type: number }>,
): Array<{ id: string; name: string }> {
  return cmds
    .filter((c) => c.type !== PRIMARY_ENTRY_POINT)
    .map((c) => ({ id: c.id, name: c.name }));
}
