import {LoopError} from './store.mjs';
import {readCodexConfig,assertCodexManagerPolicy} from './codex-policy.mjs';

// Never inherit the server's owner/reporter, GitHub or vault credentials.
export function sdkEnvironment(source = process.env) {
  const allowed = ['PATH','Path','HOME','USERPROFILE','SYSTEMROOT','SystemRoot','WINDIR','TEMP','TMP','APPDATA','LOCALAPPDATA','LANG','LC_ALL'];
  return Object.fromEntries(allowed.filter(k => typeof source[k] === 'string').map(k => [k,source[k]]));
}
function providerError(error) {
  const message = String(error?.message ?? '');
  const limited = /usage.?limit|rate.?limit|quota|\b429\b|limit reached/i.test(message);
  const failure = new LoopError(limited ? 429 : 502, limited ? 'Anbieterlimit erreicht.' : 'SDK-Planung fehlgeschlagen.');
  failure.code = limited ? 'usage_limit' : /context.*(limit|length|window)/i.test(message) ? 'context_limit' : 'provider_error';
  return failure;
}
const validModel = model => typeof model === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(model);

export async function makeCodexPlanner({model, workingDirectory, CodexClass, environment = sdkEnvironment(),readConfiguration=readCodexConfig,threadSource='red-loop-manager'} = {}) {
  if(!['red-loop-manager','red-loop-coder'].includes(threadSource))throw Error('Supported SDK client role required.');
  if (!validModel(model) || typeof workingDirectory !== 'string') throw Error('Explicit Codex model and isolated planning directory required.');
  const Codex = CodexClass ?? (await import('@openai/codex-sdk')).Codex;
  const filesystem='{'+Object.entries({':root':'deny',[workingDirectory]:'read'}).map(([path,access])=>JSON.stringify(path)+'='+JSON.stringify(access)).join(',')+'}';
  const options={env:sdkEnvironment(environment),config:{default_permissions:'red_loop_manager',features:{shell_tool:false,js_repl:false,multi_agent:false,multi_agent_v2:false,apps:false}},
    configOverrides:['mcp_servers={}','apps={}','permissions.red_loop_manager.filesystem='+filesystem,'permissions.red_loop_manager.network.enabled=false']};
  const overrides=[...options.configOverrides,'default_permissions="red_loop_manager"',...Object.entries(options.config.features).map(([k,v])=>'features.'+k+'='+JSON.stringify(v))];
  const codex = new Codex(options);
  return {kind:'codex',model,async plan(prompt, schema, signal) {
    const config=await readConfiguration({environment:options.env,configOverrides:overrides,workingDirectory,signal});
    assertCodexManagerPolicy(config,workingDirectory);
    // Planning receives a host-observed snapshot as data, never the source repo
    // as cwd. Manager cannot modify code or inherit the project's MCP config.
    // Do not pass a legacy --sandbox preset: it would replace the stricter
    // named profile with root-readable permissions, exposing private files.
    const thread = codex.startThread({model,workingDirectory,skipGitRepoCheck:true,approvalPolicy:'never',webSearchMode:'disabled',additionalDirectories:[],threadSource});
    try {
      const result = await thread.run(prompt,{outputSchema:schema,signal});
      if (!result.finalResponse || result.finalResponse.length > 64000 || !result.usage) throw Error('No completed planner output');
      return {value:JSON.parse(result.finalResponse),sessionId:thread.id,usage:result.usage ?? null};
    } catch(error) { throw providerError(error); }
  }};
}

export async function makeClaudePlanner({model, workingDirectory, queryFunction, environment = sdkEnvironment(), maxBudgetUsd} = {}) {
  if (!validModel(model) || typeof workingDirectory !== 'string' || typeof maxBudgetUsd !== 'number' || !Number.isFinite(maxBudgetUsd) || maxBudgetUsd <= 0 || maxBudgetUsd > 100) throw Error('Explicit Claude model, isolated directory and approved budget required.');
  const query = queryFunction ?? (await import('@anthropic-ai/claude-agent-sdk')).query;
  return {kind:'claude',model,async plan(prompt, schema, signal) {
    const abortController = new AbortController(), abort = () => abortController.abort();
    if (signal?.aborted) abort(); else signal?.addEventListener('abort',abort,{once:true});
    try {
      const stream = query({prompt,options:{model,cwd:workingDirectory,env:sdkEnvironment(environment),
        tools:[],disallowedTools:['*'],mcpServers:{},strictMcpConfig:true,settingSources:[],plugins:[],
        settings:{disableAllHooks:true},permissionMode:'default',permissionPrompts:'none',
        canUseTool:async()=>({behavior:'deny',message:'RED LOOP manager has no coding or external tools.'}),
        maxTurns:2,maxBudgetUsd,abortController,outputFormat:{type:'json_schema',schema}}});
      for await (const message of stream) {
        if (message.type !== 'result') continue;
        if (message.subtype !== 'success' || message.is_error) throw Error((message.errors ?? []).join(' '));
        const value = message.structured_output ?? JSON.parse(message.result);
        if (JSON.stringify(value).length > 64000) throw Error('Invalid planner output');
        return {value,sessionId:message.session_id,usage:{costUsd:message.total_cost_usd ?? null}};
      }
      throw Error('No completed planner result');
    } catch(error) { throw providerError(error); }
    finally { signal?.removeEventListener('abort',abort); abortController.abort(); }
  }};
}
