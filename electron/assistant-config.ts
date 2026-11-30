/** Per-thread overrides only: never change the user's global Codex settings. */
export function academicAssistantConfig(config:Record<string,unknown> = {}):Record<string,unknown> {
  const result:Record<string,unknown> = {
    'features.shell_tool':false, 'features.multi_agent':false, 'agents.enabled':false,
    'web_search':'disabled', 'apps._default.enabled':false
  }
  for (const category of ['mcp_servers','plugins','apps']) {
    const entries=config[category]
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue
    // JSON overrides do not parse quoted TOML path segments. Pass original
    // table keys instead. Overrides merge into the existing configuration;
    // only change enabled, not normalized account/config response values
    // (e.g. a null timeout is not a valid TOML float).
    result[category] = Object.fromEntries(Object.keys(entries).map((id) => [id, { enabled:false }]))
  }
  return result
}
