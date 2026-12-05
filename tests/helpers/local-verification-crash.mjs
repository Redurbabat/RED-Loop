import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Store} from '../../local/store.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeRepositories} from '../../local/repositories.mjs';
import {makeWorkspaces} from '../../local/workspaces.mjs';
import {makeCodingEngine} from '../../local/coding.mjs';
import {makeDockerRuntime} from '../../local/docker-runtime.mjs';
import {makeVerification} from '../../local/verification.mjs';

// Acceptance fixture: terminate the host process with an actual container live.
const fixture=JSON.parse(readFileSync(0,'utf8')),store=new Store(fixture.db),automation=makeAutomation(store);
const repositories=makeRepositories({repositories:{'owner/project':fixture.checkout},privateDirectory:join(fixture.directory,'private')});
const workspaces=makeWorkspaces(store,{repositories,directory:join(fixture.directory,'worktrees')}),coding=makeCodingEngine(store,{automation,workspaces});
const runtime=makeDockerRuntime({socketPath:fixture.socketPath});
const verification=makeVerification(store,{automation,workspaces,coding,runtime:{...runtime,async start(row,signal){await runtime.start(row,signal);process.exit(77);}},directory:join(fixture.directory,'red-loop-local-data','verification-snapshots'),image:fixture.image,timeoutMs:60000});
await verification.create(fixture.runId,fixture.body);
process.exit(78);
