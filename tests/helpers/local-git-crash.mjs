import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Store} from '../../local/store.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeRepositories} from '../../local/repositories.mjs';
import {makeWorkspaces} from '../../local/workspaces.mjs';
import {makeCodingEngine} from '../../local/coding.mjs';
import {makeGitCommits} from '../../local/git-commits.mjs';

// Test-only actual abrupt process exit after the Git reference side effect.
const fixture=JSON.parse(readFileSync(0,'utf8'));
const store=new Store(fixture.db),automation=makeAutomation(store);
const repositories=makeRepositories({repositories:{'owner/project':fixture.checkout},privateDirectory:join(fixture.directory,'private')});
const workspaces=makeWorkspaces(store,{repositories,directory:join(fixture.directory,'worktrees')});
const coding=makeCodingEngine(store,{automation,workspaces});
const commits=makeGitCommits(store,{automation,repositories,workspaces,coding,directory:join(fixture.directory,'git-operations'),author:{name:'RED Fixture',email:'fixture@example.invalid'},afterReference(){process.exit(77);}});
commits.create(fixture.runId,fixture.body);
process.exit(78); // Must never reach normal completion.
