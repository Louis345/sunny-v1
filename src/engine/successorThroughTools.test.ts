import fs from 'node:fs';
import {spellingActivityMenu} from './spellingTeachingTools';
import {spellingActivityCatalog} from './assignmentPlanner';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {readDoorRequest} from '../scripts/fixtures/plannerDoorRequest';
import {linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import {seedSpellingLab} from '../scripts/fixtures/spellingEvidenceFirst';
import {oldFormDecisionStage,plainDraw,saveOldFormDecision,successorToolReply} from '../scripts/fixtures/successorToolConversation';
import {plannerTransportPolicy} from './plannerTransport';
import {buildInitialEngagementTheory,writeEngagementTheory} from './engagementTheory';
import {getLearningCycle} from './learningCycleRepository';
import {buildSpellingRecallItems} from './learningCycleIngest';
import {createLearningCycle} from './learningCycleRepository';
import {currentBoardInstance} from './learningBoardInstances';
import {prepareSuccessorBoard} from './canonicalProgressionGenerator';
import {resolveAdaptiveMathDraftDir} from './adaptiveMathDiscovery';
import {resolveChildContextDir} from '../utils/contextRoot';
import {strictBudget} from './plannerTransport';
import * as runtime from './learningCycleRuntime';
import {transitionLearningCycle} from './learningCycleRepository';
import * as canvas from './adventureBoardCanvas';

// Board 3 is the feedback loop: after she plays, the Planner decides and orders the next board.
// It now works through small locked tools, like Discovery and Teaching; nothing is sent back.
const roots:string[]=[];
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
const childId='tools-lab',homeworkId='lab-assignment',words=['write','island'];
const wordRadarConfig={recallMode:'hidden_word_recall',inputMode:'keyboard'};
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function fixture(withLaunchCodes=false){
 const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),'sunny-successor-tools-'));roots.push(rootDir);
 vi.stubEnv('SUNNY_CONTEXT_ROOT',path.join(rootDir,'src/context'));
 vi.stubGlobal('fetch',()=>{throw Error('lab_forbids_network');});
 seedSpellingLab(rootDir,words,'',childId);
 const items=buildSpellingRecallItems({homeworkId,words,evidenceIds:['school:lab'],measurementRole:'practice',exposure:'practiced',occasionId:'radar-check'});
 const evidenceContract={academic:true,engagement:true,companionObservations:true,spellingItems:Object.fromEntries(items.map(item=>[item.id,item])),nativeConfig:{activityId:'word-radar',wordRadarConfig}};
 const configFile=path.join(resolveAdaptiveMathDraftDir(childId,homeworkId,{rootDir}),'native-instruments','radar-check.json');
 const configuration={version:1,node:{id:'radar-check',type:'word-radar',activityId:'word-radar',targets:words,difficulty:1,title:'Radar Check',wordRadarConfig},evidenceContract};
 fs.mkdirSync(path.dirname(configFile),{recursive:true});fs.writeFileSync(configFile,JSON.stringify(configuration));
 const localArtifactPath=`/${path.relative(resolveChildContextDir(childId,{rootDir}),configFile).split(path.sep).join('/')}`;
 createLearningCycle({childId,homeworkId,domain:'spelling',assignment:{title:'Lab assignment',contentFingerprint:'lab',capturedEvidenceIds:['school:lab'],targets:words},academicTheory:{theoryId:'lab-theory',revision:1,hypothesis:'Recall needs practice',supportCriteria:[],reviseCriteria:[],falsifyCriteria:[]},engagementTheory:null,boardDefinition:linearJourneyFixture(['radar-check']),initialLifecycle:'board_ready',nodes:[{
  nodeId:'radar-check',role:'baseline',title:'Radar Check',state:'ready',implementationType:'word-radar',academicTarget:{domain:'spelling',skill:'spelling',targets:words},algorithmOwner:'ai_tutor',theoryId:'lab-theory',experimentId:'radar-check',mechanic:'word-radar',theme:'world',openingScreen:{title:'Radar Check',purpose:'Check'},generationPrompt:null,
  artifactBinding:{contentId:`${homeworkId}:radar-check`,artifactId:`${homeworkId}:radar-check:native`,localArtifactPath,localArtworkPath:'/generated/world.jpeg',contractFingerprint:sha(configuration),validationStatus:'passed'},
  artwork:{status:'ready',localPath:'/generated/world.jpeg',prompt:null},sfxContract:[],companionContract:{events:[]},evidenceContract,evidenceIds:[],
 }]},{rootDir});
 if(withLaunchCodes)for(const item of items)runtime.recordSpellingDiscoveryAttempt({childId,homeworkId,attempt:{attemptId:`a-${item.wordId}`,itemId:item.id,attemptedValue:'rite',observedAt:new Date(0).toISOString()},artifactHash:'f'.repeat(64),sessionId:'first-session',launchId:'launch-1'},{rootDir});
 runtime.recordCanonicalNodeCompletion({childId,homeworkId,nodeId:'radar-check',sessionId:'first-session',result:{completed:true,accuracy:0,timeSpent_ms:100,targetResults:items.map(item=>({target:item.id,correct:false,attemptedValue:'rite'}))}},{rootDir});
 // The recorded decision re-runs the proven radar and also asks for a brand-new game.
 const instrument=(nodeId:string)=>({nodeId,title:nodeId.split(':')[1],academicTarget:'Spelling',mechanic:'word-radar',theme:'world',openingPurpose:'Practice',spelling:{wordIds:items.map(item=>item.wordId),measurementRole:'practice',responseMode:'spelling_letters'}});
 const decision={status:'revised',reason:'Re-check with the proven radar.',progressionAction:'generate_support',preserve:[],change:[],testNext:[],nextEvidenceRequired:['Independent evidence'],predictionEvaluationIds:[],
  nextInstruments:[instrument(`${homeworkId}:radar-check`),instrument(`${homeworkId}:treasure-dig`)],boardDefinition:linearJourneyFixture([`${homeworkId}:radar-check`,`${homeworkId}:treasure-dig`])};
 const requests:any[]=[];
 const stream=vi.fn((payload:any)=>{requests.push(structuredClone(payload));return {finalMessage:async()=>successorToolReply(decision,payload)};});
 return {rootDir,items,requests,stream,request:{childId,homeworkId,client:{messages:{stream}} as never,draw:plainDraw}};
}

it('builds the next board through small locked tools, re-running only built-ins, with no correction stage',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 // A short conversation of locked tools, never the old single form.
 expect(f.stream).toHaveBeenCalledTimes(4);
 const tools=f.requests[0].tools;
 // REL-01: four tools, every instrument still an action behind one of them; the first turn looks up her history ids.
 expect(tools.map((tool:any)=>tool.name)).toEqual(['look','decide','build','add_explainer','finish']);
 expect(readDoorRequest(f.requests[0]).names.sort()).toEqual(['decide','add_step','add_explainer','add_reward','read_record','read_board_wording','ask_parents','set_daily_goal','set_test_plan','remove_step','set_order','add_choice','finish_board','allowed_values'].sort());
 expect(tools.filter((tool:any)=>tool.name!=='add_explainer').every((tool:any)=>tool.strict===true)).toBe(true);
 expect(strictBudget(tools.filter((tool:any)=>tool.strict===true)).unsupported).toEqual([]);
 expect(f.requests[0].tool_choice).toEqual({type:'auto'});
 // On offer: the proven radar to re-run and the certified games and modes; a brand-new game cannot be ordered at all.
 expect(readDoorRequest(f.requests[1]).offered('add_step','built_in')).toEqual(['radar-check',...spellingActivityMenu(spellingActivityCatalog(childId)).choices]);
 vi.spyOn(canvas,'verifyPreparingBoardCanvas').mockResolvedValue(undefined);
 const generateHtml=vi.fn(async()=>'<html></html>');
 const after=await prepareSuccessorBoard({childId,homeworkId,generateHtml,generateArtwork:async()=>'/generated/world.jpeg',validate:async()=>({passed:true,failures:[]})},opts);
 const board=currentBoardInstance(after);
 expect(board.kind).toBe('successor');
 const nodes=after.nodes.filter(node=>board.nodeIds.includes(node.nodeId));
 expect(nodes).toHaveLength(1);
 expect(nodes[0]).toMatchObject({implementationType:'word-radar',state:'ready'});
 expect(generateHtml).not.toHaveBeenCalled();
 // Every turn is a saved receipt; no correction or patch stage exists.
 const stages=fs.readdirSync(path.join(resolveChildContextDir(childId,{rootDir:f.rootDir}),'homework','cycles','.planner',homeworkId),{recursive:true}).map(String).filter(name=>name.endsWith('.stage.json'));
 expect(stages.some(name=>/-tools-turn-1\.stage\.json$/.test(name))).toBe(true);
 expect(stages.filter(name=>/correction|patch/.test(name))).toEqual([]);
});

// 2026-10-24: only a received old-form decision replays. A frozen old request that was never
// answered is not sent as the retired single form, and a saved decision is never patched by a purchase.
it('decides through the tools when an old single-form request was frozen but never answered',async()=>{
 const f=fixture();
 const {draftDir,stage}=await oldFormDecisionStage({rootDir:f.rootDir,childId,homeworkId});
 const request={model:'claude-sonnet-5',max_tokens:32000,messages:[{role:'user',content:'old'}],tools:[{name:'decide_learning_cycle_progression',input_schema:{type:'object'}}],tool_choice:{type:'tool',name:'decide_learning_cycle_progression'}};
 fs.mkdirSync(draftDir,{recursive:true});fs.writeFileSync(path.join(draftDir,`${stage}.request.json`),JSON.stringify({request,snapshot:null,policy:plannerTransportPolicy('claude-sonnet-5',32000,300000)}));
 await runtime.advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
 expect(f.requests.flatMap((row:any)=>row.tools.map((tool:any)=>tool.name))).not.toContain('decide_learning_cycle_progression');
 expect(readDoorRequest(f.requests[0]).names).toContain('decide');
});

it('never buys a citation patch for a saved old-form decision',async()=>{
 const f=fixture();
 await saveOldFormDecision({rootDir:f.rootDir,childId,homeworkId,decision:{status:'revised',reason:'Saved.',progressionAction:'collect_more_evidence',preserve:[],change:[],testNext:[],nextEvidenceRequired:['More'],predictionEvaluationIds:['not-an-evaluation'],nextInstruments:[]}});
 await runtime.advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir}).catch(()=>undefined);
 expect(f.stream).not.toHaveBeenCalled();
 const {draftDir}=await oldFormDecisionStage({rootDir:f.rootDir,childId,homeworkId});
 expect((fs.readdirSync(path.dirname(draftDir),{recursive:true}) as string[]).map(String).filter(name=>/citation-patch/.test(name))).toEqual([]);
});

// 2026-10-25 Saori catch: Reina finished her Teaching board and the Planner decided her next one, but
// engagement bookkeeping updated her cycle 10 seconds later. A "chart changed during the decision" check
// forced a retry, the retry rebuilt the Planner's question from the newer chart, collided with the saved
// turns, and blocked the cycle. Logs named both steps; the lab child had no engagement record, so the
// robot never lived through it. A decision belongs to the evidence batch that closed; later changes are
// later evidence, and the Planner's question is frozen when the batch closes.
it('publishes the next board when engagement updates while the Planner decides, buying nothing twice',async()=>{
 const f=fixture();
 const draw=async(journey:any)=>{writeEngagementTheory(childId,buildInitialEngagementTheory({childId,domain:'spelling',homeworkId}),{rootDir:f.rootDir});return plainDraw(journey);};
 const cycle=await runtime.advanceCanonicalCycleFromEvidence({...f.request,draw},{rootDir:f.rootDir});
 expect(cycle.lifecycle).not.toBe('blocked');
 expect(cycle.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 expect(f.stream).toHaveBeenCalledTimes(4);
});

it('publishes the drafted board when the Planner cannot answer its one look',async()=>{
 const f=fixture();
 const answer=f.stream.getMockImplementation()!;
 f.stream.mockImplementation((...args:any[])=>{if(f.stream.mock.calls.length>=4)return {finalMessage:async()=>{throw Object.assign(new Error('lab_provider_down'),{status:400});}} as never;return (answer as any)(...args);});
 const warn=vi.spyOn(console,'warn');
 const cycle=await runtime.advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
 expect(cycle.lifecycle).not.toBe('blocked');
 expect(getLearningCycle(childId,homeworkId,{rootDir:f.rootDir})!.boards?.at(-1)?.kind).toBe('successor');
 expect(warn.mock.calls.flat().join(' ')).toContain('[self-check] [unfinished] draft-stands');
 warn.mockRestore();
});

it('replays the frozen question after a restart even though the chart changed meanwhile',async()=>{
 const f=fixture();
 const crash=async()=>{throw Object.assign(new Error('lab_process_stopped'),{status:503});};
 await expect(runtime.advanceCanonicalCycleFromEvidence({...f.request,draw:crash},{rootDir:f.rootDir})).rejects.toThrow('lab_process_stopped');
 expect(f.stream).toHaveBeenCalledTimes(4);
 writeEngagementTheory(childId,buildInitialEngagementTheory({childId,domain:'spelling',homeworkId}),{rootDir:f.rootDir});
 const noCall=vi.fn(()=>{throw new Error('must_not_buy_the_decision_again');});
 const cycle=await runtime.advanceCanonicalCycleFromEvidence({...f.request,client:{messages:{stream:noCall}} as never},{rootDir:f.rootDir});
 expect(noCall).not.toHaveBeenCalled();
 expect(cycle.lifecycle).not.toBe('blocked');
 expect(getLearningCycle(childId,homeworkId,{rootDir:f.rootDir})!.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
});

// BUGS.md S3 (owner decision 2026-11-17): one dropped connection must not leave her with no next board when no
// person is there to approve the retry (the kids now start Sunny alone, and at the library). Sunny approves the same
// one retry itself, once per decision; a second drop stays blocked for a person. Why the logs did not save her: they
// showed the block, but nobody was watching. Why the lab missed it: every lab retry was approved by a test, not code.
it('retries a dropped next-board question once by itself, and a second drop stays blocked',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 let calls=0;
 const dropOnce=(...args:unknown[])=>{calls+=1; if(calls===1) throw new Error('Request was aborted.'); return (f.stream as (...a:unknown[])=>unknown)(...args);};
 const decided=await runtime.advanceCanonicalCycleFromEvidence({...f.request,client:{messages:{stream:dropOnce}} as never},opts);
 expect(decided.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 const history=decided.decisionHistory.map(row=>row.eventType);
 expect(history.filter(type=>type==='block')).toHaveLength(1);
 expect(history.filter(type=>type==='planner_retry_authorized')).toHaveLength(1);
 expect(decided.decisionHistory.find(row=>row.eventType==='planner_retry_authorized')!.reason).toMatch(/automatic/i);

 const g=fixture(),gopts={rootDir:g.rootDir};
 const alwaysDrops=vi.fn(()=>{throw new Error('Request was aborted.');});
 await expect(runtime.advanceCanonicalCycleFromEvidence({...g.request,client:{messages:{stream:alwaysDrops}} as never},gopts)).rejects.toThrow();
 const blocked=getLearningCycle(childId,homeworkId,gopts)!;
 expect(blocked.lifecycle).toBe('blocked');
 expect(blocked.decisionHistory.filter(row=>row.eventType==='planner_retry_authorized')).toHaveLength(1);
 expect(alwaysDrops).toHaveBeenCalledTimes(2);
});

// 2026-11-04, human-caught: Saori changed Wi-Fi while Reina's next-board question was in flight. The
// request aborted, the cycle blocked as provider_outcome_uncertain (correct: Sunny cannot know whether it
// was billed), but the operator retry refused that cause, so her loop stopped at board 3 with no way back.
// Logs showed the block; the lab never cut a connection mid-request.
it('lets an operator retry a cycle blocked by a request that lost its connection, then publishes',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 const aborted=()=>{throw new Error('Request was aborted.');};
 await expect(runtime.advanceCanonicalCycleFromEvidence({...f.request,client:{messages:{stream:aborted}} as never},opts)).rejects.toThrow();
 const blocked=getLearningCycle(childId,homeworkId,opts)!;
 expect(blocked.lifecycle).toBe('blocked');
 const block=blocked.decisionHistory.at(-1)!;
 expect(block.reason).toMatch(/^provider_outcome_uncertain:/);
 const reopened=runtime.authorizeCanonicalPlannerRetry({childId,homeworkId,blockedDecisionId:block.decisionId,reason:'The connection dropped; one fresh attempt approved'},opts);
 expect(reopened.lifecycle).toBe(block.fromLifecycle);
 expect(reopened.observations).toEqual(blocked.observations);
 // One approval buys one attempt; it cannot be approved again.
 expect(()=>runtime.authorizeCanonicalPlannerRetry({childId,homeworkId,blockedDecisionId:block.decisionId,reason:'again'},opts)).toThrow('planner_retry_not_eligible');
 f.stream.mockClear();
 const decided=await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 expect(decided.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 expect(f.stream).toHaveBeenCalled();
});

// Human-caught 2026-11-05: Reina's retry after a dropped connection ran out of room (max_tokens) on the
// tools Planner's first turn. The operator retry then failed: it looked for the old single-form receipt
// the tools Planner never writes, so her next board stayed blocked the night before her test.
it('lets an operator retry a tools Planner answer that ran out of room, then publishes',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 const truncated=()=>({finalMessage:async()=>({id:'msg_truncated',type:'message',role:'assistant',model:'claude-sonnet-5',content:[{type:'text',text:'Thinking about her board'}],stop_reason:'max_tokens',stop_sequence:null,usage:{input_tokens:10,output_tokens:16000}})});
 await expect(runtime.advanceCanonicalCycleFromEvidence({...f.request,client:{messages:{stream:truncated}} as never},opts)).rejects.toThrow();
 const blocked=getLearningCycle(childId,homeworkId,opts)!;
 expect(blocked.lifecycle).toBe('blocked');
 const block=blocked.decisionHistory.at(-1)!;
 expect(block.reason).toBe('planner_decision_invalid:planner_response_max_tokens');
 const reopened=runtime.authorizeCanonicalPlannerRetry({childId,homeworkId,blockedDecisionId:block.decisionId,reason:'Ran out of room; one fresh attempt approved'},opts);
 expect(reopened.lifecycle).toBe(block.fromLifecycle);
 f.stream.mockClear();
 const decided=await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 expect(decided.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 expect(f.stream).toHaveBeenCalled();
});

// Human-caught 2026-11-04: Reina's next-board question was 536K characters and Ila's 1.39M, growing
// about 250K a board, because every answer, prediction and decision was sent twice or sixteen times
// and padded with indentation. The first turn ran into the 5-minute deadline. Each fact goes once.
it('sends the Planner each fact once, without padding',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 const content=f.requests[0].messages[0].content;
 const prompt=typeof content==='string'?content:content.map((block:any)=>block.text??'').join('');
 const observationIds=getLearningCycle(childId,homeworkId,opts)!.observations.map(row=>row.observationId);
 expect(observationIds.length).toBeGreaterThan(0);
 // 2026-11-10: every answer is in her record, read with read_record, once; the question carries summaries.
 const record=JSON.stringify(frozenQuestion(f.rootDir).facts.record.observations);
 for(const id of observationIds){expect(record.match(new RegExp(`"observationId":"${id}"`,'g'))?.length,id).toBe(1);expect(prompt.match(new RegExp(`"observationId":\\s*"${id}"`,'g'))?.length??0,id).toBeLessThanOrEqual(1);}
 expect(prompt).not.toMatch(/\n {2,}"/);
});

// Issue #56: the Planner reads her attempts without operational codes it cannot use, while the
// chart keeps every code exactly as recorded.
it('leaves operational codes out of the question and keeps them in her chart',async()=>{
 const f=fixture(true),opts={rootDir:f.rootDir};
 const stored=()=>getLearningCycle(childId,homeworkId,opts)!.observations.flatMap(row=>row.confounds);
 const operational=(value:string)=>/^(artifact_hash|launch_id):/.test(value);
 expect(stored().some(operational)).toBe(true);
 await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 const content=f.requests[0].messages[0].content;
 const prompt=typeof content==='string'?content:content.map((block:any)=>block.text??'').join('');
 expect(prompt).not.toMatch(/artifact_hash:|launch_id:/);
 // Her answers are in the record the Planner reads with read_record (2026-11-10): clean there too.
 const record=JSON.stringify(frozenQuestion(f.rootDir).facts.record.observations);
 expect(record).not.toMatch(/artifact_hash:|launch_id:/);
 expect(record).toContain('first_response');
 expect(stored().some(operational)).toBe(true);
});

// Human-caught 2026-11-04: Ila solved a word in Wheel of Words by picking letters; her cycle said only
// "response not captured", so the Planner never saw that she solved it or how many tries it took.
// A letter game's own report is kept as a labelled practice fact; it is never scored as recall.
it('keeps what a letter game reported about each word as practice, never as recall',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 const cycle=runtime.recordCanonicalNodeCompletion({childId,homeworkId,nodeId:'radar-check',sessionId:'letter-game',result:{completed:true,accuracy:0.67,timeSpent_ms:74000,
  targetResults:[{target:f.items[0].id,correct:true,attempts:3,scaffoldLevel:1},{target:f.items[1].id,correct:false,attempts:5,scaffoldLevel:1}]}},opts)!;
 const [solved,unsolved]=cycle.observations.filter(row=>row.sourceId.includes('letter-game'));
 expect(solved.result).toEqual({observedErrorType:'response_not_captured'});
 expect(solved.provenance).toBe('practice');
 expect(solved.confounds).toEqual(expect.arrayContaining(['game_reported:solved','game_reported_attempts:3']));
 expect(unsolved.confounds).toEqual(expect.arrayContaining(['game_reported:not_solved','game_reported_attempts:5']));
});

// 2026-10-25: Reina's next board was blocked by that bug before the fix shipped. "Blocked" waits for a
// person; the operator retry accepted only truncated answers, so a cycle blocked by a since-fixed bug
// had no logged way back. The retry also accepts that cause, sets the collided turns aside (never
// deleted), and the fixed code decides fresh.
it('lets an operator retry a cycle blocked by the fixed stage-changed bug, then publishes',async()=>{
 const f=fixture(),opts={rootDir:f.rootDir};
 const crash=async()=>{throw Object.assign(new Error('lab_process_stopped'),{status:503});};
 await expect(runtime.advanceCanonicalCycleFromEvidence({...f.request,draw:crash},opts)).rejects.toThrow('lab_process_stopped');
 const {draftDir,stage}=await oldFormDecisionStage({rootDir:f.rootDir,childId,homeworkId});
 // As before the fix: no frozen question, and the chart has moved on since the saved turns.
 fs.rmSync(path.join(draftDir,`${stage}-tools.question.json`),{force:true});
 writeEngagementTheory(childId,buildInitialEngagementTheory({childId,domain:'spelling',homeworkId}),{rootDir:f.rootDir});
 const before=getLearningCycle(childId,homeworkId,opts)!;
 const blocked=transitionLearningCycle(childId,homeworkId,before.revision,{type:'block',reason:`planner_decision_invalid:provider_stage_request_changed:${stage}-tools-turn-1`},opts);
 const blockedDecisionId=blocked.decisionHistory.at(-1)!.decisionId;
 const reopened=runtime.authorizeCanonicalPlannerRetry({childId,homeworkId,blockedDecisionId,reason:'The stage-changed bug is fixed'},opts);
 expect(reopened.lifecycle).toBe(before.lifecycle);
 const superseded=path.join(draftDir,'superseded',blockedDecisionId.replace(/[^a-zA-Z0-9_-]+/g,'_'));
 expect(fs.readdirSync(superseded).filter(name=>name.startsWith(`${stage}-tools-turn-`))).toHaveLength(4);
 f.stream.mockClear();
 const decided=await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 expect(decided.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 expect(f.stream).toHaveBeenCalledTimes(4);
});

/** The Planner question as Sunny froze it, with the record read_record serves. */
function frozenQuestion(rootDir:string):{facts:{record:{observations:unknown[]}}}{
 const file=fs.readdirSync(rootDir,{recursive:true}).map(String).find(name=>name.endsWith('tools.question.json'))!;
 return JSON.parse(fs.readFileSync(path.join(rootDir,file),'utf8'));
}

// BUGS.md S38 (Ila, 2026-11-18): her session end and the scorecard each started the after-Boss decision; the second
// rebuilt turn 1 from changed facts and blocked her board. Why the human caught it: her board would have sat on the
// waiting screen the morning of her test. Why logs missed it: two [actions-offered] lines a minute apart looked normal.
// Why the lab missed it: every test asked once. Rule: one decision per homework at a time; a second caller joins it.
it("runs one next-board decision when two callers ask at once", async () => {
 const f=fixture(true);const opts={rootDir:f.rootDir};
 const [a,b]=await Promise.all([runtime.advanceCanonicalCycleFromEvidence(f.request,opts),runtime.advanceCanonicalCycleFromEvidence(f.request,opts)]);
 expect(a.revision).toBe(b.revision);
 expect(a.decisionHistory.filter(row=>row.eventType==='theory_decided')).toHaveLength(1);
 expect(a.decisionHistory.some(row=>row.eventType==='block')).toBe(false);
});

// BUGS.md S39 (owner, 2026-11-18: "imagine putting this on a friend's machine, it's a bomb"): every Planner turn kept a
// full request copy uncompressed (611 MB on the kiosk). Contract 70 (owner 2026-12-03): what the Planner was asked is
// part of the record, so a committed decision's copies are gzipped and kept, and the decision names its model and hashes.
it("compresses a decision's request copies once it is committed, and the decision names its model and hashes", async () => {
 const f=fixture(true);const opts={rootDir:f.rootDir};
 const decided=await runtime.advanceCanonicalCycleFromEvidence(f.request,opts);
 expect(decided.decisionHistory.at(-1)?.eventType).toBe('theory_decided');
 const all=fs.readdirSync(f.rootDir,{recursive:true}).map(String);
 expect(all.some(name=>name.includes('provider-receipts')&&name.endsWith('.json'))).toBe(true);
 expect(all.some(name=>name.includes('provider-diagnostics')&&name.endsWith('.request.json'))).toBe(false);
 expect(all.some(name=>name.includes('provider-diagnostics')&&name.endsWith('.request.json.gz'))).toBe(true);
 expect(decided.decisionHistory.at(-1)?.provenance).toEqual({modelId:expect.any(String),promptHash:expect.stringMatching(/^[a-f0-9]{64}$/),
   requestHash:expect.stringMatching(/^[a-f0-9]{64}$/),turns:expect.any(Number)});
});
