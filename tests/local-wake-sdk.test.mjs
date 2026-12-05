import test from 'node:test';
import assert from 'node:assert/strict';
import {wakeSdkConfig,makeWakeSdkExecutor,WAKE_REVIEW_SCHEMA,wakeSdkGrant} from '../local/wake-sdk.mjs';

test('wake SDK configuration is empty by default',()=>assert.deepEqual(wakeSdkConfig({}),[]));
test('Claude and Codex wake lanes have distinct provider keys',()=>{
  const configs=wakeSdkConfig({RED_LOOP_CLAUDE_WAKE_MODEL:'claude-owner',RED_LOOP_CLAUDE_WAKE_BUDGET_USD:'0.25',RED_LOOP_CODEX_WAKE_MODEL:'codex-owner'});
  assert.deepEqual(configs,[{kind:'claude',model:'claude-owner',provider:'claude:wake:claude-owner',maxBudgetUsd:0.25},{kind:'codex',model:'codex-owner',provider:'codex:wake:codex-owner'}]);
});
for(const budget of [undefined,'','NaN','Infinity','0','0.049','5.01','0x10','1e-1','-1',' 1 '])test('Claude wake rejects budget '+String(budget),()=>assert.throws(()=>wakeSdkConfig({RED_LOOP_CLAUDE_WAKE_MODEL:'model',RED_LOOP_CLAUDE_WAKE_BUDGET_USD:budget}),/explicit Claude wake|Explicit Claude wake/));
for(const budget of ['0.05','5'])test('Claude wake accepts boundary budget '+budget,()=>assert.equal(wakeSdkConfig({RED_LOOP_CLAUDE_WAKE_MODEL:'model',RED_LOOP_CLAUDE_WAKE_BUDGET_USD:budget})[0].maxBudgetUsd,Number(budget)));
test('orphan Claude budget is rejected',()=>assert.throws(()=>wakeSdkConfig({RED_LOOP_CLAUDE_WAKE_BUDGET_USD:'1'}),/requires a configured model/));
for(const model of ['model with space','../bad','x'.repeat(129),'model\nextra'])test('wake rejects invalid model '+JSON.stringify(model.slice(0,20)),()=>assert.throws(()=>wakeSdkConfig({RED_LOOP_CODEX_WAKE_MODEL:model}),/Invalid wake SDK model/));
const cfg={kind:'codex',model:'owner-model',provider:'codex:wake:owner-model'};
const claim={provider:cfg.provider,prompt:'Observed event; prepare a report.'};
const planner=(value={summary:'Review requested.'})=>({kind:cfg.kind,model:cfg.model,plan:async()=>({value})});
test('mismatched planner kind fails closed',()=>assert.throws(()=>makeWakeSdkExecutor(cfg,{...planner(),kind:'claude'}),/matched wake SDK planner/));
test('mismatched planner model fails closed',()=>assert.throws(()=>makeWakeSdkExecutor(cfg,{...planner(),model:'other'}),/matched wake SDK planner/));
test('tool-free executor always returns a review outcome',async()=>{
  let calls=0;const signal=new AbortController().signal;
  const p={...planner(),plan:async(prompt,schema,actualSignal)=>{
    calls++;assert.match(prompt,/tool-free/);assert.match(prompt,/untrusted data/);assert.match(prompt,/Observed event/);assert.equal(schema,WAKE_REVIEW_SCHEMA);assert.equal(actualSignal,signal);return {value:{summary:'  Report  '}};
  }};
  assert.deepEqual(await makeWakeSdkExecutor(cfg,p)(claim,signal),{outcome:'review',summary:'Report'});assert.equal(calls,1);
});
test('wrong provider cannot execute SDK request',async()=>await assert.rejects(makeWakeSdkExecutor(cfg,planner())({...claim,provider:'other'}),/Wake-SDK/));
test('aborted request never invokes planner',async()=>{
  const c=new AbortController();c.abort();
  await assert.rejects(makeWakeSdkExecutor(cfg,{...planner(),plan:async()=>assert.fail('unexpected call')})(claim,c.signal),e=>e.code==='cancelled');
});
for(const bad of [null,{}, {summary:' '},{summary:'x'.repeat(16001)},{summary:42},{summary:'ok',outcome:'approved'}])test('invalid structured review output is rejected: '+JSON.stringify(bad)?.slice(0,65),async()=>await assert.rejects(makeWakeSdkExecutor(cfg,planner(bad))(claim),/Wake-SDK-Bericht/));
test('SDK quota error is propagated to existing runner hold mechanism',async()=>{
  const err=Object.assign(new Error('limited'),{code:'usage_limit',status:429});
  await assert.rejects(makeWakeSdkExecutor(cfg,{...planner(),plan:async()=>{throw err;}})(claim),e=>e===err);
});

test('Claude SDK grant identifies the exact approved request budget',()=>{
  const [a]=wakeSdkConfig({RED_LOOP_CLAUDE_WAKE_MODEL:'model',RED_LOOP_CLAUDE_WAKE_BUDGET_USD:'0.25'});
  assert.equal(wakeSdkGrant(a),'wake-review-v1:USD:0.25');
  assert.notEqual(wakeSdkGrant({...a,maxBudgetUsd:0.5}),wakeSdkGrant(a));
});
test('Codex SDK grant does not invent a monetary spending limit',()=>assert.equal(wakeSdkGrant(cfg),'wake-review-v1'));
test('malformed or out-of-range SDK grant fails closed',()=>{
  assert.throws(()=>wakeSdkGrant({...cfg,provider:'other'}),/Invalid wake SDK grant/);
  assert.throws(()=>wakeSdkGrant({kind:'claude',model:'model',provider:'claude:wake:model',maxBudgetUsd:6}),/budget/);
});
