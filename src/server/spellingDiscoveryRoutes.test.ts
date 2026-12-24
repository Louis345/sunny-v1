import {linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import express from "express";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSpellingRecallItems, createSpellingDiscoveryCycle, buildSpellingDiscoveryPlan } from "../engine/learningCycleIngest";
import { hashDiscoveryContract, publishDiscoveryExperience } from "../engine/adaptiveMathDiscovery";
import { getLearningCycle } from "../engine/learningCycleRepository";
import { setupRoutes } from "./routes";
import { registerActiveVoiceSessionManager, __resetVoiceSessionRegistryForTests } from "./voice-session-registry";
vi.mock("../shared/childRegistry", async (original) => ({ ...await original<typeof import("../shared/childRegistry")>(), listChildProfileIds: () => ["lab-child"] }));
const roots: string[] = [];
const servers: ReturnType<ReturnType<typeof express>["listen"]>[] = [];
afterEach(() => { servers.splice(0).forEach(server => server.close()); roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })); vi.unstubAllEnvs(); __resetVoiceSessionRegistryForTests(); });
async function fixture(runtime: Parameters<typeof setupRoutes>[1] = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "spelling-routes-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context")); vi.stubEnv("SUNNY_MODE", "real");
  const items = buildSpellingRecallItems({ homeworkId: "hw-words", words: ["night", "light"], evidenceIds: ["school:one"], measurementRole: "fresh_checkpoint" });
  const cycle = createSpellingDiscoveryCycle({ boardDefinition:linearJourneyFixture(["hw-words:discovery"]), childId: "lab-child", homeworkId: "hw-words", title: "Words", contentFingerprint: "source", items }, { rootDir });
  await publishDiscoveryExperience({ rootDir, childId: "lab-child", homeworkId: "hw-words", spellingItems: items, assignment: cycle.assignment, activeSessionPlan: buildSpellingDiscoveryPlan({ cycle, companion: { id: "elli", name: "Elli" } }) });
  const app = express(); app.use(express.json()); setupRoutes(app,runtime); const server = app.listen(0); servers.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/learning/lab-child/assignments/hw-words/discovery`;
  const post = (suffix: string, body: unknown) => fetch(`${base}/${suffix}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { rootDir, items, post, origin: new URL(base).origin };
}
describe("spelling through the production Discovery routes", () => {
  it("serves a native spelling config from the isolated context root", async () => {
    const { rootDir, origin } = await fixture();
    const dir = path.join(rootDir, "src/context/lab-child/homework/games/hw-words"); fs.mkdirSync(dir, { recursive: true });
    const config = { schemaVersion: 1, activityId: "letter-rush", mode: "read-and-race", topic: "Words", domain: "spelling", learningGoal: "Practice", gradeBand: "early_elementary", scaffolds: { showWord: true, letterBank: true, allowRetryBeforeScore: true, companionHints: false }, words: [{ id: "frozen-night", text: "night" }], evidencePolicy: { writesPracticeEvidence: true, writesMasteryEvidence: false, requiresPerTargetResult: true, allowedEvidence: ["practice"] } };
    fs.writeFileSync(path.join(dir, "practice.json"), JSON.stringify(config));
    const response = await fetch(`${origin}/api/activity-config/lab-child/hw-words/practice.json`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ words: [{ id: "frozen-night", text: "night" }], evidencePolicy: { writesMasteryEvidence: false } });
  });
  it("uses live support provenance, grades frozen answers, and ignores forged correctness", async () => {
    const { rootDir, items, post } = await fixture();
    registerActiveVoiceSessionManager("lab-child", { noteExternalEvent() {}, getSessionId: () => "s1", getDiscoveryAttemptContext: () => ({ nodeId: getLearningCycle("lab-child", "hw-words", {rootDir})!.nodes[0].nodeId, support: { status: "unassisted", scaffolds: [] }, instrumentSignals: [], artifactHash: hashDiscoveryContract(items), sessionId: "s1" }) });
    const body = { attemptId: "a1", sessionId: "s1", itemId: items[0].id, attemptedValue: "nite", observedAt: "2026-09-08T12:00:00Z", supportEventIds: [], instrumentSignals: [], correct: true, constructId: "invented", assistance: "unassisted" };
    expect((await post("attempt", body)).status).toBe(200);
    expect((await post("attempt", body)).status).toBe(200);
    const cycle = getLearningCycle("lab-child", "hw-words", { rootDir })!;
    expect(cycle.observations).toHaveLength(1);
    expect(cycle.observations[0]).toMatchObject({ result: { correct: false }, constructLinks: [{ constructId: items[0].constructId }], assistance: { status: "unassisted" } });
  });
  it("does not infer independence without a live server context and keeps Not sure unknown", async () => {
    const { rootDir, items, post } = await fixture();
    const body = { attemptId: "a1", itemId: items[0].id, attemptedValue: "", skipped: true, observedAt: "2026-09-08T12:00:00Z", supportEventIds: [], instrumentSignals: [] };
    expect((await post("attempt", body)).status).toBe(200);
    expect((await post("attempt", body)).status).toBe(200);
    const observed = getLearningCycle("lab-child", "hw-words", { rootDir })!.observations[0];
    expect(observed.result.correct).toBeUndefined(); expect(observed.assistance.status).toBe("unknown");
    expect((await post("complete", {})).status).toBe(409);
  });
});

it('rejects a live spelling node mismatch before recording any response',async()=>{
 const {rootDir,items,post}=await fixture();
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getDiscoveryAttemptContext:()=>({nodeId:'other-node',support:{status:'unassisted',scaffolds:[]},instrumentSignals:[],artifactHash:hashDiscoveryContract(items),sessionId:'s1'})});
 const response=await post('attempt',{attemptId:'wrong-node',sessionId:'s1',itemId:items[0].id,attemptedValue:'night',observedAt:'2026-10-03T12:00:00Z',supportEventIds:[],instrumentSignals:[]});
 expect(response.status).toBe(409);
 expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toHaveLength(0);
});

it('does not infer independent spelling evidence from a live context missing its node identity',async()=>{
 const {rootDir,items,post}=await fixture();
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getDiscoveryAttemptContext:()=>({support:{status:'unassisted',scaffolds:[]},instrumentSignals:[],artifactHash:hashDiscoveryContract(items),sessionId:'s1'})});
 expect((await post('attempt',{attemptId:'missing-node',sessionId:'s1',itemId:items[0].id,attemptedValue:'night',observedAt:'2026-10-03T12:00:00Z',supportEventIds:[],instrumentSignals:[]})).status).toBe(200);
 const observation=getLearningCycle('lab-child','hw-words',{rootDir})!.observations[0];
 expect(observation.assistance.status).toBe('unknown');
 expect(observation.provenance).toBe('practice');
});

it.each([false,true])('writes a typed response through the original HTTP endpoint (practice=%s)',async(practice)=>{
 const {rootDir,items,post}=await fixture();
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {presentOriginalSpellingItem}=await import('../chart/spelling/originalResponses');const {exportEvents}=await import('../chart/exportEvents');
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
 const p=presentOriginalSpellingItem(db,{assignmentId:'hw-words',sessionId:'s1',nodeId,launchId:'launch',sourceItemId:items[0].id,word:'night',instrument:practice?'practice':'discovery',shown:{lettersVisible:false,hint:practice?null:false,companionHelp:practice?null:false}});
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getDiscoveryAttemptContext:()=>({nodeId,launchId:'launch',chartItemId:String(p.payload.itemId),practice,audioReplays:practice?null:1,support:{status:practice?'unknown':'unassisted',scaffolds:[]},instrumentSignals:[],artifactHash:hashDiscoveryContract(items),sessionId:'s1'})});
 const body={attemptId:'typed-answer',sessionId:'s1',itemId:items[0].id,attemptedValue:'nite',observedAt:'2026-10-03T12:00:00Z',supportEventIds:[],instrumentSignals:[]};
 expect((await post('attempt',body)).status).toBe(200);
 __resetVoiceSessionRegistryForTests();
 expect((await post('attempt',body)).status).toBe(200);
 const responses=exportEvents(db).filter(e=>e.type==='response.observed');
 expect(responses).toHaveLength(1);
 expect(responses[0].payload).toMatchObject({rawResponse:'nite',sourceResponseId:'typed-answer',support:{audioReplays:practice?null:1,companionHelp:practice?null:false}});
 expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations[0].result.correct).toBe(false);
 }finally{db.close();}
});

it('does not advance the legacy cycle when the configured chart cannot record the response',async()=>{
 const {rootDir,items,post}=await fixture();
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getDiscoveryAttemptContext:()=>({nodeId:getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId,launchId:'launch',chartItemId:'missing-presentation',audioReplays:0,support:{status:'unassisted',scaffolds:[]},instrumentSignals:[],artifactHash:hashDiscoveryContract(items),sessionId:'s1'})});
 const response=await post('attempt',{attemptId:'failed-write',sessionId:'s1',itemId:items[0].id,attemptedValue:'night',observedAt:'2026-10-03T12:00:00Z',supportEventIds:[],instrumentSignals:[]});
 expect(response.status).toBe(409);
 expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toHaveLength(0);
});

it.each(['wrong-node','wrong-token','missing'] as const)('refuses spelling completion with %s launch provenance',async(kind)=>{
 const {rootDir,origin}=await fixture();
 const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
 if(kind==='missing')vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getSpellingLaunch:()=>kind==='missing'?undefined:({homeworkId:'hw-words',nodeId:kind==='wrong-node'?'actual-explainer':nodeId,launchId:'server-launch',launchToken:kind==='wrong-token'?'other':'token'})});
 const response=await fetch(origin+'/api/learning-cycle/node-complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({childId:'lab-child',homeworkId:'hw-words',nodeId,result:{sessionId:'completion',voiceSessionId:'s1',launchToken:'token',completed:true,accuracy:1}})});
 expect(response.status).toBe(409);
 expect(await response.json()).toMatchObject({error:kind==='missing'?'spelling_completion_launch_required':'spelling_completion_launch_mismatch'});
 expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toHaveLength(0);
});

it.each(['letter-rush','word-radar'])('records native answers once while preserving HTTP ownership for %s',async(activityId)=>{
 const {rootDir,items}=await fixture();
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {presentOriginalSpellingItem}=await import('../chart/spelling/originalResponses');const {exportEvents}=await import('../chart/exportEvents');const {handleGameEventForSession}=await import('./game-event-handler');
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
 const p=presentOriginalSpellingItem(db,{assignmentId:'hw-words',sessionId:'native-voice',nodeId,launchId:'native-launch',sourceItemId:items[0].id,word:'night',instrument:'practice',shown:{lettersVisible:true,hint:null,companionHelp:null}});
 const s={chartChildId:'lab-child',getSessionId:()=> 'native-voice',getSpellingLaunch:()=>({homeworkId:'hw-words',nodeId,launchId:'native-launch',launchToken:'token'}),getDiscoveryAttemptContext:()=>({sessionId:'native-voice',nodeId,launchId:'native-launch',chartItemId:String(p.payload.itemId),artifactHash:hashDiscoveryContract(items),practice:true,spellingShown:true,audioReplays:null,support:{status:'unknown',scaffolds:[]},instrumentSignals:[]}),noteExternalEvent:vi.fn()};
 const event={type:'attempt_event',activityId,nodeId,launchToken:'token',attemptId:'native-answer',target:items[0].id,word:'night',domain:'spelling',attemptedValue:'nite',correct:true,quality:5,timestamp:Date.parse('2026-10-04T03:40:00Z')};
 handleGameEventForSession(s,event);handleGameEventForSession(s,event);
 const responses=exportEvents(db).filter(e=>e.type==='response.observed');
 if(activityId==='word-radar'){expect(responses).toHaveLength(0);expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toHaveLength(0);return;}
 expect(responses).toHaveLength(1);
 expect(responses[0].payload).toMatchObject({rawResponse:'nite',support:{spellingShown:true,hint:null,companionHelp:null,audioReplays:null}});
 const observations=getLearningCycle('lab-child','hw-words',{rootDir})!.observations;expect(observations).toHaveLength(1);expect(observations[0]).toMatchObject({childResponse:'nite',result:{correct:false},provenance:'practice'});
 handleGameEventForSession(s,{...event,attemptId:'wrong-launch',launchToken:'other'});
 expect(exportEvents(db).filter(e=>e.type==='response.observed')).toHaveLength(1);
 db.close();const reopened=openChart('lab-child');
 try{const {recoverOriginalSpellingDeliveries}=await import('./originalSpellingCommit');expect(recoverOriginalSpellingDeliveries(reopened,'hw-words')).toEqual({recovered:1});expect(exportEvents(reopened).filter(e=>e.type==='response.observed')).toHaveLength(1);expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toEqual(observations);}finally{reopened.close();}
 }finally{db.close();}
});

// G8, 2026-11-10 rating: letters caught mid-word ("ornm") were saved as misspellings. The rating caught it comparing
// each saved wrong answer with its word; the logs said "recorded" because the attempt was well formed; the lab never sent
// a game's incomplete try. The game contract now marks letters left when a word ends as incomplete; the server must keep
// them as an incomplete try, with no right/wrong, never as a misspelling.
it('saves a built game\'s incomplete try as incomplete, never as a misspelling',async()=>{
 const {rootDir,items}=await fixture();
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {presentOriginalSpellingItem}=await import('../chart/spelling/originalResponses');const {exportEvents}=await import('../chart/exportEvents');const {handleGameEventForSession}=await import('./game-event-handler');
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
 const p=presentOriginalSpellingItem(db,{assignmentId:'hw-words',sessionId:'native-voice',nodeId,launchId:'native-launch',sourceItemId:items[0].id,word:'night',instrument:'practice',shown:{lettersVisible:false,hint:null,companionHelp:null}});
 const s={chartChildId:'lab-child',getSessionId:()=> 'native-voice',getSpellingLaunch:()=>({homeworkId:'hw-words',nodeId,launchId:'native-launch',launchToken:'token'}),getDiscoveryAttemptContext:()=>({sessionId:'native-voice',nodeId,launchId:'native-launch',chartItemId:String(p.payload.itemId),artifactHash:hashDiscoveryContract(items),practice:true,spellingShown:false,audioReplays:null,support:{status:'unknown',scaffolds:[]},instrumentSignals:[]}),noteExternalEvent:vi.fn()};
 handleGameEventForSession(s,{type:'attempt_event',activityId:'generated-game',nodeId,launchToken:'token',attemptId:'gave-up',target:items[0].id,word:'night',domain:'spelling',attemptedValue:'nik',incomplete:true,timestamp:Date.parse('2026-11-10T19:40:00Z')});
 const [observation]=getLearningCycle('lab-child','hw-words',{rootDir})!.observations;
 expect(observation).toMatchObject({childResponse:'nik',result:{observedErrorType:'incomplete_response'}});
 expect(observation.result.correct).toBeUndefined();
 expect(observation.confounds).toContain('response_disposition:incomplete');
 expect(exportEvents(db).filter(e=>e.type==='response.observed')[0].payload).toMatchObject({rawResponse:'nik',status:'unknown'});
 }finally{db.close();}
},20_000);

it('uses captured native answers at completion instead of adding the client summary again',async()=>{
 const {rootDir,items,origin}=await fixture();
 const {createLearningCycle}=await import('../engine/learningCycleRepository');const {recordSpellingDiscoveryAttempt}=await import('../engine/learningCycleRuntime');
 const template=getLearningCycle('lab-child','hw-words',{rootDir})!;
 createLearningCycle({childId:template.childId,domain:template.domain,assignment:template.assignment,academicTheory:template.academicTheory,engagementTheory:template.engagementTheory,homeworkId:'hw-native',initialLifecycle:'baseline_active',nodes:[{...template.nodes[0],nodeId:'native',role:'baseline',state:'completed',implementationType:'letter-rush'}]},{rootDir});
 recordSpellingDiscoveryAttempt({childId:'lab-child',homeworkId:'hw-native',sessionId:'voice',launchId:'native-launch',attempt:{attemptId:'native-raw',itemId:items[0].id,attemptedValue:'nite',observedAt:'2026-10-04T03:50:00Z'},support:{status:'unknown',scaffolds:[]}},{rootDir});
 const before=getLearningCycle('lab-child','hw-native',{rootDir})!;
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 'voice',getSpellingLaunch:()=>({homeworkId:'hw-native',nodeId:'native',launchId:'native-launch',launchToken:'token'})});
 const response=await fetch(origin+'/api/learning-cycle/node-complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({childId:'lab-child',homeworkId:'hw-native',nodeId:'native',result:{sessionId:'completion',voiceSessionId:'voice',launchToken:'token',completed:true,accuracy:1,targetResults:[{target:items[0].id,correct:true,attemptedValue:'night'}]}})});
 expect(response.status).toBe(200);
 const after=getLearningCycle('lab-child','hw-native',{rootDir})!;
 expect(after.observations).toEqual(before.observations);
 expect(after.evidence.academic.find(row=>row.evidenceId==='completion:native:completion')?.accuracy).toBe(0);
});

it('records a launched chunk choice as a limitation, never as a whole-word answer',async()=>{
 const {rootDir}=await fixture();const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');const {handleGameEventForSession}=await import('./game-event-handler');
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
 const s={chartChildId:'lab-child',getSessionId:()=> 'voice',getSpellingLaunch:()=>({homeworkId:'hw-words',nodeId,launchId:'launch',launchToken:'token'}),noteExternalEvent:vi.fn()};
 const event={type:'attempt_event',domain:'spelling',nodeId,launchToken:'token',attemptId:'choice',evidenceLimitation:'non_spelling_response',rawChoice:'ight',aggregateAccuracy:null};
 handleGameEventForSession(s,event);handleGameEventForSession(s,event);
 const facts=exportEvents(db);expect(facts.filter(e=>e.type==='activity.limited')).toHaveLength(1);
 expect(facts.find(e=>e.type==='activity.limited')?.payload).toMatchObject({rawChoice:'ight',reason:'non_spelling_response',launchId:'launch'});
 expect(facts.filter(e=>e.type==='response.observed')).toHaveLength(0);expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations).toHaveLength(0);
 handleGameEventForSession(s,{...event,attemptId:'wrong',launchToken:'other'});expect(exportEvents(db).filter(e=>e.type==='activity.limited')).toHaveLength(1);
 }finally{db.close();}
});

it('commits Elli help on hidden practice as assisted in both canonical stores',async()=>{
 const {rootDir,origin}=await fixture();
 const {createLearningCycle}=await import('../engine/learningCycleRepository');const {SessionManager}=await import('./session-manager');const chart=await import('../profiles/childChart');
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');
 const template=getLearningCycle('lab-child','hw-words',{rootDir})!;
 const node=structuredClone(template.nodes[0]);node.nodeId='practice';node.role='baseline';node.state='ready';
 for(const item of Object.values(node.evidenceContract.spellingItems!)){item.lineage.measurementRole='practice';item.lineage.exposure='practiced';}
 node.artifactBinding!.contractFingerprint=hashDiscoveryContract(Object.values(node.evidenceContract.spellingItems!));
 createLearningCycle({childId:'lab-child',homeworkId:'hw-practice',domain:'spelling',assignment:template.assignment,academicTheory:template.academicTheory,engagementTheory:template.engagementTheory,initialLifecycle:'baseline_active',nodes:[node]},{rootDir});
 const spy=vi.spyOn(chart,'getChildChart').mockImplementation(()=>({learningCycle:getLearningCycle('lab-child','hw-practice',{rootDir})}) as any);
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
  recordAssignment(db,{assignmentId:'hw-practice',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
  const s:any=Object.assign(Object.create(SessionManager.prototype),{chartChildId:'lab-child',childName:'Lab',sessionId:'s-practice',companion:{name:'Elli'},companionPresence:'collapsed',ttsBridge:null,send:vi.fn(),debugRecorder:{recordEvent:vi.fn(),recordGameTrace:vi.fn()},turnSM:{getState:()=> 'IDLE'}});
  s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'practice',launchToken:'token'});
  const item=Object.values(node.evidenceContract.spellingItems!)[0];
  s.updateCurrentBoardSnapshot({game:'word-radar',practiceCapture:true,nodeId:'practice',itemId:item.id,phase:'response',answerVisibility:'hidden',launchToken:'token'});
  expect(s.buildCurrentBoardContextForTurn()).toContain('ARPABET: N AY1 T');
  s.recordCompanionHelpTurn('Can you sound it out?','Listen to the sounds in night.');
  registerActiveVoiceSessionManager('lab-child',s);
  const response=await fetch(origin+'/api/learning/lab-child/assignments/hw-practice/discovery/attempt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attemptId:'helped-practice',sessionId:'s-practice',launchToken:'token',itemId:item.id,attemptedValue:'night',observedAt:'2026-10-20T03:00:00Z',supportEventIds:[],instrumentSignals:[]})});
  expect(response.status).toBe(200);
  expect(exportEvents(db).find(e=>e.type==='response.observed')?.payload).toMatchObject({support:{companionHelp:true}});
  expect(getLearningCycle('lab-child','hw-practice',{rootDir})!.observations[0]).toMatchObject({assistance:{status:'assisted'},provenance:'practice'});
 }finally{spy.mockRestore();db.close();}
});

it.each([false,true])('completes captured post-check practice without duplicating evidence or calling the Planner (blocked=%s)',async(blocked)=>{
 const forecast=vi.fn(async()=>undefined);
 const fixIt=vi.fn(()=>new Promise<undefined>(()=>{}));
 const {rootDir,origin,items}=await fixture({forecastSpelling:forecast,afterStop:fixIt});
 const runtime=await import('../engine/learningCycleRuntime');
 const repository=await import('../engine/learningCycleRepository');
 let cycle=getLearningCycle('lab-child','hw-words',{rootDir})!;
 cycle.lifecycle='baseline_evaluating';cycle.nodes[0].role='baseline';cycle.boards![0].kind='teaching';
 const {boardTopologyHash}=await import('../engine/learningBoardInstances');
 cycle.boards![0].topologyHash=boardTopologyHash(cycle,cycle.boards![0]);
 fs.writeFileSync(path.join(rootDir,'src/context/lab-child/homework/cycles/hw-words.json'),JSON.stringify(cycle));
 if(blocked)cycle=repository.transitionLearningCycle('lab-child','hw-words',cycle.revision,{type:'block',reason:'planner_response_max_tokens'},{rootDir});
 const nodeId=cycle.nodes[0].nodeId;
 runtime.recordSpellingDiscoveryAttempt({childId:'lab-child',homeworkId:'hw-words',sessionId:'s1',launchId:'server-launch',attempt:{attemptId:'post-check-row',itemId:items[0].id,attemptedValue:'night',observedAt:new Date().toISOString()},support:{status:'unassisted',scaffolds:[]}},{rootDir});
 registerActiveVoiceSessionManager('lab-child',{noteExternalEvent(){},getSessionId:()=> 's1',getSpellingLaunch:()=>({homeworkId:'hw-words',nodeId,launchId:'server-launch',launchToken:'token'})});
 const advance=vi.spyOn(runtime,'advanceCanonicalCycleFromEvidence');
 try{
 const response=await fetch(origin+'/api/learning-cycle/node-complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({childId:'lab-child',homeworkId:'hw-words',nodeId,result:{sessionId:'practice-completion',voiceSessionId:'s1',launchToken:'token',completed:true,accuracy:1}})});
 expect(response.status).toBe(200);
 expect(advance).not.toHaveBeenCalled();
 expect(forecast).not.toHaveBeenCalled();
 // Contract 82: a finished stop asks for her next fix-it lesson, once, and does not wait for it.
 expect(fixIt).toHaveBeenCalledTimes(1);expect(fixIt).toHaveBeenCalledWith({childId:'lab-child',cycle:expect.objectContaining({homeworkId:'hw-words'})});
 const after=getLearningCycle('lab-child','hw-words',{rootDir})!;
 expect(after.lifecycle).toBe(cycle.lifecycle);
 expect(after.observations).toHaveLength(1);
 expect(after.observations[0].observationId).toBe('post-check-row');
 expect(after.observations[0].provenance).toBe('practice');
 expect(after.observations[0].confounds.filter(c=>c==='post_board_practice')).toHaveLength(1);
 expect(after.predictionEvaluations).toEqual(cycle.predictionEvaluations);
 }finally{advance.mockRestore();}
});

/**
 * 2026-11-10: Ila typed with the kiosk keyboard in Japanese mode; "forgot" arrived as "フォrゴt" and was saved wrong in
 * both stores. Human caught it reading saved answers; logs showed only ids; lab fixtures only ever type ASCII.
 * The native game path and the Discovery route must both save her letters and tell the companion the keyboard fact.
 */
it('saves her typed letters, not Japanese-keyboard kana, in both stores and tells the companion',async()=>{
 const {rootDir,items,post}=await fixture();
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {presentOriginalSpellingItem}=await import('../chart/spelling/originalResponses');const {exportEvents}=await import('../chart/exportEvents');const {handleGameEventForSession}=await import('./game-event-handler');
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));const db=openChart('lab-child');
 try{
  recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
  const nodeId=getLearningCycle('lab-child','hw-words',{rootDir})!.nodes[0].nodeId;
  const native=presentOriginalSpellingItem(db,{assignmentId:'hw-words',sessionId:'native-voice',nodeId,launchId:'native-launch',sourceItemId:items[0].id,word:'night',instrument:'practice',shown:{lettersVisible:true,hint:null,companionHelp:null}});
  const facts:string[]=[];
  const s={chartChildId:'lab-child',getSessionId:()=> 'native-voice',getSpellingLaunch:()=>({homeworkId:'hw-words',nodeId,launchId:'native-launch',launchToken:'token'}),getDiscoveryAttemptContext:()=>({sessionId:'native-voice',nodeId,launchId:'native-launch',chartItemId:String(native.payload.itemId),artifactHash:hashDiscoveryContract(items),practice:true,spellingShown:true,audioReplays:null,support:{status:'unknown',scaffolds:[]},instrumentSignals:[]}),noteExternalEvent:(e:{summary:string})=>facts.push(e.summary)};
  handleGameEventForSession(s,{type:'attempt_event',activityId:'letter-rush',nodeId,launchToken:'token',attemptId:'kana-answer',target:items[0].id,word:'night',domain:'spelling',attemptedValue:'ニght',timestamp:Date.parse('2026-11-10T15:00:00Z')});
  expect(exportEvents(db).filter(e=>e.type==='response.observed')[0].payload).toMatchObject({rawResponse:'night',status:'answered'});
  expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations[0]).toMatchObject({childResponse:'night',result:{correct:true}});
  expect(facts.join(' ')).toMatch(/Japanese/);
  const probe=presentOriginalSpellingItem(db,{assignmentId:'hw-words',sessionId:'s1',nodeId,launchId:'probe-launch',sourceItemId:items[1].id,word:'light',instrument:'discovery',shown:{lettersVisible:false,hint:false,companionHelp:false}});
  const routeFacts:string[]=[];
  registerActiveVoiceSessionManager('lab-child',{noteExternalEvent:(e:{summary:string})=>routeFacts.push(e.summary),getSessionId:()=> 's1',getDiscoveryAttemptContext:()=>({nodeId,launchId:'probe-launch',chartItemId:String(probe.payload.itemId),audioReplays:0,support:{status:'unassisted',scaffolds:[]},instrumentSignals:[],artifactHash:hashDiscoveryContract(items),sessionId:'s1'})});
  expect((await post('attempt',{attemptId:'kana-probe',sessionId:'s1',itemId:items[1].id,attemptedValue:'リghー',observedAt:'2026-11-10T15:01:00Z',supportEventIds:[],instrumentSignals:[]})).status).toBe(200);
  expect(exportEvents(db).filter(e=>e.type==='response.observed')[1].payload).toMatchObject({rawResponse:'リghー',status:'ambiguous'});
  expect(getLearningCycle('lab-child','hw-words',{rootDir})!.observations[1].result).toEqual({observedErrorType:'keyboard_ime_unscorable'});
  expect(routeFacts.join(' ')).toMatch(/Japanese/);
 }finally{db.close();}
});

// Contract 82: the page of a fix-it stop sends what she wrote; the server marks it and says nothing about right or wrong.
it('saves her fix-it answer once, marked by the server, and refuses a child it does not know',async()=>{
 const {rootDir,origin}=await fixture();
 vi.stubEnv('SUNNY_CHART_DIR',path.join(rootDir,'charts'));
 const {openChart}=await import('../chart/db'),{exportEvents}=await import('../chart/exportEvents'),{saveFixIt}=await import('../engine/fixIt');
 openChart('lab-child').close();
 await saveFixIt({childId:'lab-child',speak:async()=>Buffer.from('mp3'),made:{lessonId:'L1',subject:'spelling',problemId:'p1',attempt:1,title:'t',story:'s',picture:'p',cause:'c',approach:'a',why:'w',sources:[],model:'lab',costUsd:0,steps:[['askNumber','How many?',4]],questions:[{id:'q1',set:'right_after',kind:'word',ask:'',word:'cabin',answer:'cabin'}]}});
 const send=(child:string,wrote:string)=>fetch(`${origin}/api/fix-it/${child}/answer`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lessonId:'L1',questionId:'q1',wrote,correct:true})});
 const first=await send('lab-child','cadin');
 expect(first.status).toBe(200);expect(await first.json()).toEqual({ok:true});
 expect((await send('lab-child','cabin')).status).toBe(200);
 expect((await send('someone-else','cabin')).status).toBe(404);
 const db=openChart('lab-child');
 try{expect(exportEvents(db).filter(row=>row.type==='fix_it.answered').map(row=>row.payload)).toEqual([{lessonId:'L1',set:'right_after',questionId:'q1',asked:'cabin',wrote:'cadin',correct:false}]);}finally{db.close();}
});
