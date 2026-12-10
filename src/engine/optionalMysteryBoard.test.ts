import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {choiceJourneyFixture,linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import {journeyChoiceAvailable,journeyFrontier,journeyStopsLeft,renderBoardDefinition,type AdventureBoardDefinition} from '../shared/adventureBoardDefinition';
import {seedSpellingLab} from '../scripts/fixtures/spellingEvidenceFirst';
import {builtInWordRadar} from '../scripts/fixtures/builtInSpellingActivity';
import {buildSpellingRecallItems} from './learningCycleIngest';
import {canonicalJourneyFrontier,canonicalJourneyLaunchable,canonicalStopsLeft,createLearningCycle,getLearningCycle,projectLearningCycle,type CreateLearningCycleInput,type LearningCycleNodeRole,type LearningCycleRecordV2} from './learningCycleRepository';
import {publishBoardInstance} from './learningBoardInstances';
import * as runtime from './learningCycleRuntime';

// SES-1209-03, human catch 2026-12-09: a board whose learning stops were done stayed unfinished until the child
// played its Mystery reward break; only then did the Planner's next-board decision start and the call ticket arrive.
// Why the human caught it: the companion called the Mystery the last thing between her and finishing.
// Why the logs did not: the completion line was right for the rule as written (every stop with a node counted).
// Why the lab missed it: no board fixture paired a Mystery with learning stops and finished without playing it.
// Owner decision 2026-12-09: the Mystery is optional. It never blocks the board's end and never counts in stops left.
const roots:string[]=[];
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
const childId='mystery-lab',homeworkId='lab-assignment',words=['write','island'];

function board(sequence:readonly [string,LearningCycleNodeRole][]){
 const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),'sunny-optional-mystery-'));roots.push(rootDir);
 vi.stubEnv('SUNNY_CONTEXT_ROOT',path.join(rootDir,'src/context'));
 vi.stubGlobal('fetch',()=>{throw Error('lab_forbids_network');});
 seedSpellingLab(rootDir,words,'',childId);
 const items=buildSpellingRecallItems({homeworkId,words,evidenceIds:['school:lab'],measurementRole:'practice',exposure:'practiced',occasionId:'first'});
 const input:CreateLearningCycleInput={childId,homeworkId,domain:'spelling',assignment:{title:'Lab assignment',contentFingerprint:'lab',capturedEvidenceIds:['school:lab'],targets:words},academicTheory:{theoryId:'lab-theory',revision:1,hypothesis:'Practice may help',supportCriteria:[],reviseCriteria:[],falsifyCriteria:[]},engagementTheory:null,initialLifecycle:'baseline_ready',
  nodes:sequence.map(([nodeId,role])=>({nodeId,role,title:nodeId,state:'ready',academicTarget:{domain:'spelling',skill:'spelling',targets:role==='mystery'?[]:words},algorithmOwner:role==='mystery'?'activity-affinity':'ai_tutor',theoryId:'lab-theory',experimentId:nodeId,mechanic:'word-radar',theme:'world',openingScreen:{title:nodeId,purpose:'Practice'},generationPrompt:null,artwork:{status:'ready',localPath:'/generated/world.jpeg',prompt:null},sfxContract:[],companionContract:{events:[]},evidenceIds:[],
   ...builtInWordRadar({rootDir,childId,homeworkId,nodeId,title:nodeId,items})}) as never)};
 // A published teaching board, as the Planner leaves it.
 const published=publishBoardInstance({...input,boards:[]} as unknown as LearningCycleRecordV2,{kind:'teaching',definition:linearJourneyFixture(sequence.map(([id])=>id)) as never,predecessorBoardId:null,plannerDecisionId:'lab',evidenceIds:[],nodeIds:input.nodes.map(node=>node.nodeId),publishedAt:new Date().toISOString()});
 createLearningCycle({...input,boards:[published]},{rootDir});
 const complete=(nodeId:string)=>runtime.recordCanonicalNodeCompletion({childId,homeworkId,nodeId,sessionId:`play-${nodeId}`,result:{completed:true,accuracy:1,timeSpent_ms:100,targetResults:items.map(item=>({target:item.id,correct:true,attemptedValue:item.word}))}},{rootDir})!;
 return {complete,cycle:()=>getLearningCycle(childId,homeworkId,{rootDir})!};
}

it('finishes a board when its learning stops are done and the Mystery is not played',()=>{
 const lab=board([['learn','baseline'],['check','baseline'],['treat','mystery']]);
 expect(canonicalStopsLeft(lab.cycle())).toBe(2);
 expect(lab.complete('learn').lifecycle).not.toMatch(/evaluating/);
 expect(canonicalStopsLeft(lab.cycle())).toBe(1);
 const finished=lab.complete('check');
 // The board's end gates the Planner's next-board decision and the call ticket.
 expect(finished.lifecycle).toBe('baseline_evaluating');
 expect(canonicalJourneyFrontier(finished)).toEqual({complete:true});
 expect(canonicalStopsLeft(finished)).toBe(0);
 // The Mystery stays on the finished board, unplayed and still playable.
 expect(finished.nodes.find(node=>node.nodeId==='treat')!.state).toBe('ready');
 expect(canonicalJourneyLaunchable(finished,'treat')).toBe(true);
 // Her board shows the finish reached, with the Mystery still open to tap.
 const shown=projectLearningCycle(finished).adventureBoard!;
 expect(shown.nodes.find(node=>node.id==='end')!.state).toBe('completed');
 expect(shown.nodes.find(node=>node.activityNodeId==='treat')!.state).toBe('available');
 expect(shown.progress?.currentNodeId).toBeUndefined();
 // Playing it later never re-opens or re-closes the board.
 expect(lab.complete('treat').lifecycle).toBe('baseline_evaluating');
});

it('never waits on a Mystery placed between learning stops',()=>{
 const lab=board([['learn','baseline'],['treat','mystery'],['check','baseline']]);
 expect(canonicalStopsLeft(lab.cycle())).toBe(2);
 lab.complete('learn');
 expect(lab.complete('check').lifecycle).toBe('baseline_evaluating');
});

it('keeps every learning stop required',()=>{
 const lab=board([['learn','baseline'],['check','baseline'],['treat','mystery']]);
 lab.complete('learn');
 expect(lab.complete('treat').lifecycle).not.toMatch(/evaluating/);
 expect(canonicalJourneyFrontier(lab.cycle())?.complete).toBe(false);
 expect(canonicalStopsLeft(lab.cycle())).toBe(1);
});

// PR #79 review: a Mystery inside a fork option must not make the choice for her, and every choice rule
// must read the same optional ids as the board's end.
describe('a Mystery in a fork',()=>{
 const routes=(...ids:string[])=>ids.map(id=>({id,label:`Go ${id}`,nodeIds:[id]}));
 const fork=(opening:string[],tail:string[])=>choiceJourneyFixture(routes('treat','extra'),opening,tail) as AdventureBoardDefinition;

 it('waits for her pick when one option is only the Mystery',()=>{
  const definition=fork(['learn'],['check']);
  expect(journeyFrontier(definition,{},['learn','check'],[],['treat'])).toMatchObject({choiceId:'choice',complete:false});
  expect(journeyStopsLeft(definition,{},['learn','check'],[],['treat'])).toBe(1);
  // Her pick of the Mystery is a real choice: the board then finishes.
  expect(journeyFrontier(definition,{choice:'treat'},['learn','check'],[],['treat'])).toEqual({complete:true});
  expect(journeyFrontier(definition,{},['learn','check','extra'],[],['treat'])).toEqual({complete:true});
 });

 it('never finishes a board of only a fork with nothing played',()=>{
  const definition=fork([],[]);
  expect(journeyFrontier(definition,{},[],[],['treat']).complete).toBe(false);
  expect(journeyStopsLeft(definition,{},[],[],['treat'])).toBe(1);
 });

 it('closes the fork once the board is finished without its Mystery',()=>{
  const definition=choiceJourneyFixture(routes('x','y'),['a'],['treat']) as AdventureBoardDefinition;
  expect(journeyChoiceAvailable(definition,{},['a','x'],'choice',[],true,['treat'])).toBe(false);
  const shown=renderBoardDefinition(definition,{boardId:'board',planId:'plan',childId:'synthetic',domain:'spelling',allowReadyActivitySelection:true,
   activities:['a','x','y','treat'].map(id=>({id,verified:true,state:['a','x'].includes(id)?'completed':'ready'})),completedNodeIds:['a','x'],optional:['treat']});
  expect(shown.nodes.find(node=>node.id==='end')!.state).toBe('completed');
  expect(shown.nodes.find(node=>node.id==='choice')!.state).not.toBe('available');
  expect(shown.choiceSets![0].options.every(option=>option.state==='locked')).toBe(true);
  expect(shown.nodes.find(node=>node.activityNodeId==='treat')!.state).toBe('available');
 });
});

it('shows an unplayed Mystery as not taken on a finished fixed-order board',()=>{
 const shown=renderBoardDefinition(linearJourneyFixture(['learn','treat','check']) as AdventureBoardDefinition,{boardId:'board',planId:'plan',childId:'synthetic',domain:'reading',
  activities:['learn','treat','check'].map(id=>({id,verified:true,state:id==='treat'?'ready':'completed'})),completedNodeIds:['learn','check'],optional:['treat']});
 expect(shown.nodes.find(node=>node.id==='end')!.state).toBe('completed');
 expect(shown.nodes.find(node=>node.activityNodeId==='treat')!.lock?.label).toBe('Not taken');
});
