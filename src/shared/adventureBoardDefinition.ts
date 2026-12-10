import { z } from 'zod';
import {layoutJourney,DEFAULT_THEME_PRESET,type PortalPlacement} from './boardLayout';

const id = z.string().min(1).regex(/^\S(?:[\s\S]*\S)?$/, 'Leading/trailing whitespace is not an authored identity or label.');
const point = z.object({ x: z.number(), y: z.number() }).strict();
const geometry = z.object({ landscape: z.array(point).max(8), portrait: z.array(point).max(8) }).strict();
const palette = z.object({ path:id, completed:id, available:id, locked:id, current:id, preview:id, text:id, panel:id }).strict();
/** The same schema describes the authoring tool and validates its immutable output. */
export const adventureBoardDefinitionSchema = z.object({
  version: z.literal(2), title: id, rationale: id, rootPathId: id.describe("Shared opening and closing sequence. Options name separate insertion paths, never this root path."),
  portals: z.array(z.object({
    id, label:id, kind:z.enum(['start','activity','choice','endpoint']), activityNodeId:id.optional(),
    icon:id.optional(), thumbnailUrl:id.optional(),
    position:z.object({ landscape:point, portrait:point }).strict(),
  }).strict()).min(1).max(128),
  paths:z.array(z.object({ id, portalIds:z.array(id).max(128).describe("Ordered portals. An option path contains only its branch segment after the choice: omit already-visited start/choice portals and shared closing portals resumed from the root.") }).strict()).min(1).max(32),
  choices:z.array(z.object({ id, portalId:id, purpose:id, options:z.array(z.object({ id, label:id, pathId:id, hypothesis:id }).strict()).min(2).max(8) }).strict()).max(12),
  edges:z.array(z.object({ id, from:id, to:id, style:z.enum(['solid','dashed','glow']).optional(), controlPoints:geometry.optional() }).strict()).max(256),
  theme:z.object({ background:z.object({type:z.enum(['image','gradient','solid']),value:id}).strict(), palette }).strict(),
  singlePathReason:id.optional(),
  pattern:id.optional().describe("The map artist's named design idea, kept so later maps can be different."),
}).strict();
export type AdventureBoardDefinition = z.infer<typeof adventureBoardDefinitionSchema>;
/** What a Planner may author: the pattern belongs to the map artist and never enters a Planner tool. */
export const authoredBoardDefinitionSchema=adventureBoardDefinitionSchema.omit({pattern:true});
/** Planner authors semantics; the existing Creator supplies presentation only. */
const adventureJourneyInputSchema = adventureBoardDefinitionSchema.omit({theme:true,portals:true,edges:true,pattern:true}).extend({
  portals:z.array(adventureBoardDefinitionSchema.shape.portals.element.omit({position:true,icon:true,thumbnailUrl:true}).strict()).min(1).max(128),
  edges:z.array(adventureBoardDefinitionSchema.shape.edges.element.omit({style:true,controlPoints:true}).strict()).max(256).optional(),
}).strict();
/** New authoring has one chronology. Existing saved edge identities remain read-only. */
export const ADVENTURE_JOURNEY_TOOL_SCHEMA=z.toJSONSchema(adventureJourneyInputSchema.omit({edges:true}),{io:'input'});
export const adventureJourneySchema=adventureJourneyInputSchema.transform((journey,ctx)=>{
  if(journey.edges)return {...journey,edges:journey.edges};
  const semantic={...journey,edges:[] as Array<{id:string;from:string;to:string}>};
  try{
    const connections=new Map<string,{id:string;from:string;to:string}>();
    for(const execution of journeyExecutions(semantic))for(let i=1;i<execution.portalIds.length;i++){
      const from=execution.portalIds[i-1],to=execution.portalIds[i],key=`${from}\0${to}`;
      connections.set(key,{id:`connection:${encodeURIComponent(from)}:${encodeURIComponent(to)}`,from,to});
    }
    if(connections.size>256)throw new Error('journey_capacity_exceeded');
    return {...journey,edges:[...connections.values()]};
  }catch(error){ctx.addIssue({code:'custom',path:['paths'],message:error instanceof Error?error.message:String(error)});return z.NEVER;}
});
/** The Planner's only journey: one sequence it cannot contradict. Code expands it. */
export const journeySequenceSchema=z.object({
  title:id, opening:z.array(id).max(32).describe("Activity ids every child plays first, in order."),
  choice:z.object({purpose:id.describe("The question she reads on the choice screen, written to her in a few friendly words, for example: Which way do you want to practice? It is never about her and never explains your reasoning; put that in each option's hypothesis."),label:id.describe("Short name of the choice portal on the map."),options:z.array(z.object({id,label:id,hypothesis:id,nodeIds:z.array(id).min(1).max(32)}).strict()).min(2).max(8)}).strict().optional(),
  closing:z.array(id).max(32).describe("Activity ids every child plays after the choice, in order."),
  singlePathReason:id.optional(), endpointLabel:id.describe("Name of the finish portal; never a stop's name."),
}).strict();
export type JourneySequence=z.infer<typeof journeySequenceSchema>;
export const JOURNEY_SEQUENCE_TOOL_SCHEMA=z.toJSONSchema(journeySequenceSchema,{io:'input'});
/** Mechanical and deterministic: start, activity, choice and endpoint portals, paths and connections.
 * Nothing here rejects the plan; an activity that cannot be placed is logged and left off. */
/** The form above is what the Planner is asked for; reading its answer is forgiving, because a
 * plan is never thrown away over an empty option or a missing list. */
const journeySequenceReadSchema=journeySequenceSchema.extend({opening:z.array(id).max(32).default([]),closing:z.array(id).max(32).default([]),
  choice:z.object({purpose:id,label:id,options:z.array(z.object({id,label:id,hypothesis:id,nodeIds:z.array(id).max(32).default([])})).max(8).default([])}).optional()});
export function expandJourneySequence(input:unknown,nodes:ReadonlyArray<{id:string;title?:string}>):AdventureJourneyDefinition {
  const sequence=journeySequenceReadSchema.parse(input),titles=new Map(nodes.map(node=>[node.id,node.title?.trim()||node.id]));
  const placed=new Set<string>(),portals:Array<{id:string;label:string;kind:'start'|'activity'|'choice'|'endpoint';activityNodeId?:string}>=[{id:'start',label:'Start',kind:'start'}];
  const place=(nodeIds:readonly string[],prefix:string,seen:Set<string>)=>nodeIds.flatMap(nodeId=>{
    if(!titles.has(nodeId)||seen.has(nodeId)){console.log(` 🎮 [planner] [journey] [${titles.has(nodeId)?'node-repeated':'node-missing'}] node=${nodeId}`);return [];}
    seen.add(nodeId);placed.add(nodeId);
    const portalId=`${prefix}${nodeId}`;portals.push({id:portalId,label:titles.get(nodeId)!,kind:'activity',activityNodeId:nodeId});return [portalId];
  });
  const shared=new Set<string>(),opening=place(sequence.opening,'p:',shared);
  const optionIds=new Set<string>(),branchNodeIds=new Set<string>();
  let options=(sequence.choice?.options??[]).filter(option=>!optionIds.has(option.id)&&optionIds.add(option.id)).map(option=>{
    const seen=new Set(shared),portalIds=place(option.nodeIds,`p:${option.id}:`,seen);
    return {option,portalIds,nodeIds:[...seen].filter(nodeId=>!shared.has(nodeId))};
  }).filter(row=>row.portalIds.length);
  // One surviving option is not a choice: its activities join the shared path.
  const inline=options.length===1?options[0].portalIds:[];if(options.length<2)options=[];
  options.forEach(row=>row.nodeIds.forEach(nodeId=>branchNodeIds.add(nodeId)));
  if(inline.length)portals.filter(portal=>inline.includes(portal.id)).forEach(portal=>shared.add(portal.activityNodeId!));
  if(options.length)portals.push({id:'choice',label:sequence.choice!.label,kind:'choice'});
  const closing=place(sequence.closing,'p:',new Set([...shared,...branchNodeIds]));
  // The finish reads as the finish: a label that repeats a stop's name ("Final Trophy Check Complete") becomes "Finish".
  const endLabel=sequence.endpointLabel,repeats=portals.find(portal=>portal.kind==='activity'&&endLabel.toLowerCase().startsWith(portal.label.toLowerCase()));
  if(repeats)console.log(` 🎮 [planner] [journey] [endpoint-label-repeats-stop] label=${JSON.stringify(endLabel)} stop=${repeats.activityNodeId} using=Finish`);
  portals.push({id:'end',label:repeats?'Finish':endLabel,kind:'endpoint'});
  for(const nodeId of titles.keys())if(!placed.has(nodeId))console.log(` 🎮 [planner] [journey] [node-unused] node=${nodeId}`);
  return adventureJourneySchema.parse({version:2,title:sequence.title,rationale:sequence.singlePathReason??sequence.choice?.purpose??sequence.title,rootPathId:'root',portals,
    paths:[{id:'root',portalIds:['start',...opening,...inline,...(options.length?['choice']:[]),...closing,'end']},...options.map(row=>({id:`option:${row.option.id}`,portalIds:row.portalIds}))],
    choices:options.length?[{id:'choice',portalId:'choice',purpose:sequence.choice!.purpose,options:options.map(({option})=>({id:option.id,label:option.label,pathId:`option:${option.id}`,hypothesis:option.hypothesis}))}]:[],
    ...(options.length?{}:{singlePathReason:sequence.singlePathReason??'The Planner authored one path.'}),
  });
}
export const adventureCompositionSchema = z.object({
  portals:z.array(adventureBoardDefinitionSchema.shape.portals.element.pick({id:true,position:true,icon:true,thumbnailUrl:true}).strict()).min(1).max(128),
  edges:z.array(adventureBoardDefinitionSchema.shape.edges.element.pick({id:true,style:true,controlPoints:true}).strict()).max(256),
  theme:adventureBoardDefinitionSchema.shape.theme,
}).strict();
export type AdventureJourneyDefinition=z.infer<typeof adventureJourneySchema>;
export type AdventureBoardComposition=z.infer<typeof adventureCompositionSchema>;
export function journeyFromBoardDefinition(board:AdventureBoardDefinition):AdventureJourneyDefinition {
  const {theme:_theme,portals,edges,pattern:_pattern,...journey}=board;
  return adventureJourneySchema.parse({...journey,portals:portals.map(({position:_position,icon:_icon,thumbnailUrl:_thumbnail,...portal})=>portal),edges:edges.map(({style:_style,controlPoints:_points,...edge})=>edge)});
}
export function compositionFromBoardDefinition(board:AdventureBoardDefinition):AdventureBoardComposition {
  return adventureCompositionSchema.parse({theme:board.theme,portals:board.portals.map(({id,position,icon,thumbnailUrl})=>({id,position,...(icon?{icon}:{}),...(thumbnailUrl?{thumbnailUrl}:{})})),edges:board.edges.map(({id,style,controlPoints})=>({id,...(style?{style}:{}),...(controlPoints?{controlPoints}:{})}))});
}
export function assembleAdventureBoardDefinition(journey:AdventureJourneyDefinition,composition:AdventureBoardComposition,pattern?:string):AdventureBoardDefinition {
  const semantic=adventureJourneySchema.parse(journey),visual=adventureCompositionSchema.parse(composition);
  const match=(a:readonly {id:string}[],b:readonly {id:string}[])=>a.length===b.length&&new Set(a.map(v=>v.id)).size===a.length&&new Set(b.map(v=>v.id)).size===b.length&&a.every(v=>b.some(other=>other.id===v.id));
  if(!match(semantic.portals,visual.portals)||!match(semantic.edges,visual.edges))throw new Error('board_composition_identity_invalid');
  return adventureBoardDefinitionSchema.parse({...semantic,...(pattern?.trim()?{pattern:pattern.trim()}:{}),theme:visual.theme,portals:semantic.portals.map(portal=>({...portal,...visual.portals.find(v=>v.id===portal.id)!})),edges:semantic.edges.map(edge=>({...edge,...visual.edges.find(v=>v.id===edge.id)!}))});
}

export type JourneyExecution = { id:string; selections:Record<string,string>; portalIds:string[]; activityNodeIds:string[] };
export type BoardDefinitionIssue = { code:string; message:string; id?:string };

/** Enumerate declared executions, never infer a branch from an activity inventory.
 * At most 64 executions / 4096 expansions; repeating a choice is a cycle.
 */
export function journeyExecutions(definition:AdventureJourneyDefinition):JourneyExecution[] {
  const paths = new Map(definition.paths.map(path => [path.id,path.portalIds]));
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  const choices = new Map(definition.choices.map(choice => [choice.portalId,choice]));
  const root = paths.get(definition.rootPathId);
  if (!root) throw new Error(`path_missing:${definition.rootPathId}`);
  const pending = [{ portalIds:[...root], selections:{} as Record<string,string>, cursor:0 }];
  const results:JourneyExecution[] = [];
  let steps = 0;
  while (pending.length) {
    if (++steps > 4096 || pending.length + results.length > 64) throw new Error('journey_capacity_exceeded');
    const candidate = pending.pop()!;
    let expanded = false;
    for (let index = candidate.cursor; index < candidate.portalIds.length; index++) {
      const portalId = candidate.portalIds[index];
      if (!portals.has(portalId)) throw new Error(`portal_missing:${portalId}`);
      const choice = choices.get(portalId);
      if (!choice) continue;
      if (choice.id in candidate.selections) throw new Error(`path_cycle:${choice.id}`);
      for (const option of [...choice.options].reverse()) {
        const branch = paths.get(option.pathId);
        if (!branch) throw new Error(`path_missing:${option.pathId}`);
        pending.push({
          portalIds:[...candidate.portalIds.slice(0,index + 1),...branch,...candidate.portalIds.slice(index + 1)],
          selections:{...candidate.selections,[choice.id]:option.id}, cursor:index + 1,
        });
      }
      expanded = true;
      break;
    }
    if (!expanded) results.push({ id:Object.entries(candidate.selections).map(([key,value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&') || definition.rootPathId,
      selections:candidate.selections, portalIds:candidate.portalIds,
      activityNodeIds:candidate.portalIds.flatMap((id,index) => { const portal=portals.get(id),nodeId=portal?.activityNodeId; return nodeId && !(portal?.kind==='endpoint'&&index>0&&portals.get(candidate.portalIds[index-1])?.activityNodeId===nodeId) ? [nodeId] : []; }),
    });
  }
  return results;
}

/** Drawing and bookkeeping never veto the Planner: they are reported, and paths stay authoritative. */
const BOOKKEEPING_ISSUES = new Set(['path_edge_missing','edge_not_traversable','edge_endpoint_missing','portal_unreachable','path_unreachable','single_path_reason_missing','activity_portal_missing','path_endpoints_invalid']);

/** Returns only truth problems that would misbind, repeat or break a measurement. */
export function validateBoardDefinition(definition:AdventureJourneyDefinition, activityNodeIds:readonly string[]):BoardDefinitionIssue[] {
  const issues:BoardDefinitionIssue[] = [];
  const add = (code:string,id:string,message:string) => BOOKKEEPING_ISSUES.has(code)
    ? console.log(` 🎮 [board] [bookkeeping] [${code}] ${id}: ${message}`)
    : issues.push({code,id,message});
  for (const [kind, values] of [['portal',definition.portals],['path',definition.paths],['choice',definition.choices],['edge',definition.edges]] as const) {
    const seen = new Set<string>();
    for (const value of values) { if (seen.has(value.id)) add('duplicate_id',value.id,`Duplicate ${kind} identity.`); seen.add(value.id); }
  }
  if(!definition.choices.length&&!definition.singlePathReason)add('single_path_reason_missing',definition.rootPathId,'Explain why this journey uses one path.');
  const referencedPaths=new Set([definition.rootPathId,...definition.choices.flatMap(choice=>choice.options.map(option=>option.pathId))]);
  for(const path of definition.paths)if(!referencedPaths.has(path.id))add('path_unreachable',path.id,'Path is not the root or a declared alternative.');
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  const inventory = new Set(activityNodeIds);
  const represented = new Set<string>();
  for (const portal of definition.portals) {
    if (portal.kind === 'activity' || (portal.kind === 'endpoint' && portal.activityNodeId)) {
      if (!portal.activityNodeId || !inventory.has(portal.activityNodeId)) add('activity_binding_missing',portal.id,'Bind this portal to an existing activity node.');
      else represented.add(portal.activityNodeId);
    } else if (portal.activityNodeId) add('non_activity_binding',portal.id,'Only activity and endpoint portals can bind an instrument.');
    if (portal.kind === 'choice' && !definition.choices.some(choice => choice.portalId === portal.id)) add('choice_missing',portal.id,'Choice portal has no options.');
  }
  for (const nodeId of inventory) if (!represented.has(nodeId)) add('activity_portal_missing',nodeId,'Declared activity is absent from the journey.');
  const choicePortals = new Set<string>();
  for (const choice of definition.choices) {
    if (portals.get(choice.portalId)?.kind !== 'choice' || choicePortals.has(choice.portalId)) add('choice_portal_invalid',choice.id,'Each choice needs its own declared choice portal.');
    choicePortals.add(choice.portalId);
    if (new Set(choice.options.map(option => option.id)).size !== choice.options.length) add('duplicate_option',choice.id,'Option identities must be unique within a choice.');
  }
  const edges = new Set(definition.edges.map(edge => `${edge.from}\0${edge.to}`));
  for (const edge of definition.edges) if (!portals.has(edge.from) || !portals.has(edge.to)) add('edge_endpoint_missing',edge.id,'Both edge endpoints must exist.');
  try {
    const executions = journeyExecutions(definition);
    const reached = new Set<string>();
    const traversedEdges = new Set<string>();
    for (const execution of executions) {
      execution.portalIds.forEach(id => reached.add(id));
      if(new Set(execution.portalIds).size!==execution.portalIds.length)add('repeated_portal',execution.id,'Each presentation identity can occur once per execution.');
      if(execution.portalIds.slice(1,-1).some(id=>['start','endpoint'].includes(portals.get(id)?.kind??'')))add('interior_terminal',execution.id,'Start and endpoint identify the boundaries of an execution.');
      if (portals.get(execution.portalIds[0])?.kind !== 'start' || portals.get(execution.portalIds.at(-1)!)?.kind !== 'endpoint') add('path_endpoints_invalid',execution.id,'Each execution must lead from a start to an explicit endpoint.');
      if (new Set(execution.activityNodeIds).size !== execution.activityNodeIds.length) add('repeated_instrument',execution.id,'Repeated measurements require distinct canonical activity nodes.');
      for (let i=1;i<execution.portalIds.length;i++) {
        const key = `${execution.portalIds[i-1]}\0${execution.portalIds[i]}`;
        traversedEdges.add(key);
        if (!edges.has(key)) add('path_edge_missing',execution.id,`Missing declared edge ${execution.portalIds[i-1]} -> ${execution.portalIds[i]}.`);
      }
    }
    for (const edge of definition.edges) if (!traversedEdges.has(`${edge.from}\0${edge.to}`)) add('edge_not_traversable',edge.id,'This connection is absent from every executable path.');
    for (const portal of definition.portals) if (!reached.has(portal.id)) add('portal_unreachable',portal.id,'Portal is unreachable from the declared root path.');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    add(message.split(':')[0],definition.rootPathId,message);
  }
  return issues;
}

/** The options of each choice she can still play: an option whose activities are all not ready is no option. */
function playableChoiceOptions(definition:AdventureJourneyDefinition, notReady:readonly string[]):Map<string,AdventureJourneyDefinition['choices'][number]['options']> {
  const paths = new Map(definition.paths.map(path => [path.id,path.portalIds]));
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  return new Map(definition.choices.map(choice => [choice.id,choice.options.filter(option => (paths.get(option.pathId) ?? [])
    .some(id => { const nodeId = portals.get(id)?.activityNodeId; return Boolean(nodeId && !notReady.includes(nodeId)); }))]));
}

/** A choice left with fewer than two playable options is a straight path: its one option (or none) is taken. */
function withCollapsedChoices(definition:AdventureJourneyDefinition, selections:Readonly<Record<string,string>>, notReady:readonly string[]):Record<string,string> {
  const taken = {...selections};
  for (const [choiceId,options] of playableChoiceOptions(definition,notReady)) if (!taken[choiceId] && options.length < 2) {
    taken[choiceId] = (options[0] ?? definition.choices.find(choice => choice.id === choiceId)!.options[0]).id;
  }
  return taken;
}

/** A fork she played past is decided: an untapped choice takes the first option whose games are all done
 * (owner, 2026-11-20: she played both fork games from the board and the Quest behind the fork stayed locked). */
function withPlayedChoices(definition:AdventureJourneyDefinition, selections:Readonly<Record<string,string>>, completed:readonly string[]):Record<string,string> {
  const paths = new Map(definition.paths.map(path => [path.id,path.portalIds]));
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  const taken = {...selections};
  for (const choice of definition.choices) if (!taken[choice.id]) {
    const played = choice.options.find(option => { const ids = (paths.get(option.pathId) ?? []).map(id => portals.get(id)?.activityNodeId).filter(Boolean);
      return ids.length > 0 && ids.every(id => completed.includes(id!)); });
    if (played) taken[choice.id] = played.id;
  }
  return taken;
}

/** An open choice is made only by her pick or by playing it: an option of nothing but optional stops (a Mystery)
 * never makes the choice for her (PR #79 review, 2026-12-09). */
function takesOpenChoiceForHer(definition:AdventureJourneyDefinition, execution:JourneyExecution, selections:Readonly<Record<string,string>>, optional:readonly string[]):boolean {
  const paths = new Map(definition.paths.map(path => [path.id,path.portalIds]));
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  return Object.entries(execution.selections).some(([choiceId,optionId]) => {
    if (selections[choiceId]) return false;
    const pathId = definition.choices.find(choice => choice.id === choiceId)?.options.find(option => option.id === optionId)?.pathId;
    return (paths.get(pathId ?? '') ?? []).every(id => { const nodeId = portals.get(id)?.activityNodeId; return !nodeId || optional.includes(nodeId); });
  });
}

/** Sole interpretation of selected order; completed instruments survive a route switch.
 * An optional stop (a Mystery reward break) is passed over: it never holds the board open (owner, 2026-12-09). */
export function journeyFrontier(definition:AdventureJourneyDefinition, chosen:Readonly<Record<string,string>>, completed:readonly string[], notReady:readonly string[]=[], optional:readonly string[]=[]):{activityNodeId?:string;portalId?:string;choiceId?:string;complete:boolean} {
  const choices = new Map(definition.choices.map(choice => [choice.portalId,choice]));
  for (const [choiceId,optionId] of Object.entries(chosen)) if (!definition.choices.some(choice => choice.id === choiceId && choice.options.some(option => option.id === optionId))) throw new Error(`choice_option_missing:${choiceId}:${optionId}`);
  const selections = withCollapsedChoices(definition,withPlayedChoices(definition,chosen,completed),notReady);
  const execution = journeyExecutions(definition).find(candidate => Object.entries(selections).every(([key,value]) => candidate.selections[key] === undefined || candidate.selections[key] === value));
  if (!execution) throw new Error('journey_selection_incompatible');
  // A not-ready activity is never played, and an optional one need not be, so the path passes over both.
  const done = new Set([...completed,...notReady,...optional]);
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  // Every stop on a whole route is done: the board is finished, even if she never tapped the fork (BUGS.md 2026-11-13).
  const routeDone = journeyExecutions(definition).some(candidate => Object.entries(selections).every(([key,value]) => candidate.selections[key] === undefined || candidate.selections[key] === value)
    && !takesOpenChoiceForHer(definition,candidate,selections,optional) && candidate.portalIds.every(portalId => { const id = portals.get(portalId)?.activityNodeId; return !id || done.has(id); }));
  if (routeDone) return {complete:true};
  for (const portalId of execution.portalIds) {
    const choice = choices.get(portalId);
    if (choice && !selections[choice.id]) return {portalId,choiceId:choice.id,complete:false};
    const activityNodeId = portals.get(portalId)?.activityNodeId;
    if (activityNodeId && !done.has(activityNodeId)) return {portalId,activityNodeId,complete:false};
  }
  return {complete:true};
}

/** Stops left on her path before the board is finished (owner, 2026-11-07: show how close the call is). Follows the
 * chosen route, or the first compatible route while a choice is open; a not-ready or optional stop is passed over. */
export function journeyStopsLeft(definition:AdventureJourneyDefinition, chosen:Readonly<Record<string,string>>, completed:readonly string[], notReady:readonly string[]=[], optional:readonly string[]=[]):number {
  const selections = withCollapsedChoices(definition,withPlayedChoices(definition,chosen,completed),notReady);
  const compatible = journeyExecutions(definition).filter(candidate => Object.entries(selections).every(([key,value]) => candidate.selections[key] === undefined || candidate.selections[key] === value));
  const execution = compatible.find(candidate => !takesOpenChoiceForHer(definition,candidate,selections,optional)) ?? compatible[0];
  if (!execution) return 0;
  const done = new Set([...completed,...notReady,...optional]);
  const portals = new Map(definition.portals.map(portal => [portal.id,portal]));
  const left = new Set(execution.portalIds.map(portalId => portals.get(portalId)?.activityNodeId).filter((id): id is string => Boolean(id) && !done.has(id!)));
  return left.size;
}

/** A remembered selection on an unchosen branch remains history, not a visible fork.
 * On a board she may play in any order, a choice on her path is open until the board is done. */
export function journeyChoiceAvailable(definition:AdventureJourneyDefinition,selections:Record<string,string>,completed:readonly string[],choiceId:string,notReady:readonly string[]=[],anyOrder=false,optional:readonly string[]=[]):boolean {
  const frontier=journeyFrontier(definition,selections,completed,notReady,optional);
  if(frontier.complete)return false;
  if(frontier.choiceId===choiceId)return true;
  if(!selections[choiceId]&&!anyOrder)return false;
  const taken=withCollapsedChoices(definition,selections,notReady);
  const execution=journeyExecutions(definition).find(candidate=>Object.entries(taken).every(([key,value])=>candidate.selections[key]===undefined||candidate.selections[key]===value));
  const choice=definition.choices.find(candidate=>candidate.id===choiceId);
  const index=choice&&execution?.portalIds.indexOf(choice.portalId);
  if(typeof index!=='number'||index<0)return false;
  if(anyOrder)return playableChoiceOptions(definition,notReady).get(choiceId)!.length>=2
    &&definition.choices.every(other=>!execution!.portalIds.slice(0,index).includes(other.portalId)||Boolean(taken[other.id]));
  return index<execution!.portalIds.indexOf(frontier.portalId!);
}

/** Sole rule for unfinished games and path choices: on a board she may play in any order, a game she
 * started and left does not hold the choices closed; its answers stay recorded and it stays unfinished. */
export function unfinishedActivityClosesChoices(anyOrder:boolean,activityStates:readonly (string|undefined)[]):boolean {
  return !anyOrder&&activityStates.includes('active');
}

/** The authored connections between stops she sees, joined around hidden ones along the routes she can play. */
function playableEdges(definition:AdventureBoardDefinition, notReady:readonly string[], hidden:ReadonlySet<string>):AdventureBoardDefinition['edges'] {
  if (!hidden.size) return definition.edges;
  const playable = playableChoiceOptions(definition,notReady), taken = withCollapsedChoices(definition,{},notReady);
  const edges = definition.edges.filter(edge => !hidden.has(edge.from) && !hidden.has(edge.to));
  const known = new Set(edges.map(edge => `${edge.from}\0${edge.to}`));
  for (const execution of journeyExecutions(definition)) {
    if (Object.entries(execution.selections).some(([choiceId,optionId]) => taken[choiceId] ? taken[choiceId] !== optionId : !playable.get(choiceId)!.some(option => option.id === optionId))) continue;
    const visible = execution.portalIds.filter(id => !hidden.has(id));
    for (let i = 1; i < visible.length; i++) if (!known.has(`${visible[i-1]}\0${visible[i]}`)) {
      known.add(`${visible[i-1]}\0${visible[i]}`);
      edges.push({id:`${visible[i-1]}>${visible[i]}`,from:visible[i-1],to:visible[i]});
    }
  }
  return edges;
}

export type BoardRuntimeActivity = { id:string; activityId?:string; type?:string; state?:string; encounter?:'quest'|'boss'; verified?:boolean; thumbnailUrl?:string; thumbnailPrompt?:string; gameHtmlPath?:string; activityConfigPath?:string; targets?:string[]; wordRadarConfig?:import('./adventureBoardJson').AdventureBoardWordRadarConfig };
/** Pure projection: presentation comes from the definition, operational facts from runtime. */
export function renderBoardDefinition(definition:AdventureBoardDefinition, input:{boardId:string;planId:string;childId:string;domain:string;allowReadyActivitySelection?:boolean;activities:readonly BoardRuntimeActivity[];completedNodeIds?:readonly string[];selections?:Record<string,string>;companion?:import('./adventureBoardJson').AdventureBoardCompanion;notReady?:Readonly<Record<string,string>>;optional?:readonly string[]}):import('./adventureBoardJson').AdventureBoardJson {
  const activities = new Map(input.activities.map(activity => [activity.id,activity]));
  const completed = input.completedNodeIds ?? input.activities.filter(activity => activity.state === 'completed').map(activity => activity.id);
  const notReady = Object.keys(input.notReady ?? {}).filter(id => !completed.includes(id));
  const frontier = journeyFrontier(definition,input.selections ?? {},completed,notReady,input.optional);
  const done = new Set(completed);
  // She never sees a stop she cannot play: a not-ready activity, or a choice left with fewer than two playable options.
  const playable = playableChoiceOptions(definition,notReady);
  const choices = definition.choices.filter(choice => playable.get(choice.id)!.length >= 2);
  const hidden = new Set(definition.portals.filter(portal => portal.activityNodeId ? notReady.includes(portal.activityNodeId) : portal.kind === 'choice' && !choices.some(choice => choice.portalId === portal.id)).map(portal => portal.id));
  const anyOrder = input.allowReadyActivitySelection === true;
  const availableChoices=new Set(choices.filter(choice=>!unfinishedActivityClosesChoices(anyOrder,input.activities.map(item=>item.state))&&journeyChoiceAvailable(definition,input.selections??{},completed,choice.id,notReady,anyOrder,input.optional)).map(choice=>choice.id));
  const choiceByPortal = new Map(choices.map(choice => [choice.portalId,choice]));
  const nodes:import('./adventureBoardJson').AdventureBoardNode[] = definition.portals.map(portal => {
    const activity = portal.activityNodeId ? activities.get(portal.activityNodeId) : undefined;
    const choice = choiceByPortal.get(portal.id);
    const verified = !portal.activityNodeId || (activity?.verified === true && ['ready','active','completed'].includes(activity.state ?? ''));
    const state = hidden.has(portal.id) ? 'hidden' : portal.kind === 'start' || (portal.activityNodeId && done.has(portal.activityNodeId)) ? 'completed'
      // Any order is for practice: a Quest or Boss opens only when her path reaches it, which is when its ceremony plays.
      : (input.allowReadyActivitySelection && portal.activityNodeId && verified && !activity?.encounter) || (portal.id === frontier.portalId && !choice && verified) || (choice && availableChoices.has(choice.id)) ? 'available'
      : portal.kind === 'endpoint' && frontier.complete ? 'completed'
      // Any order: the finish is her goal and a choice shows as made once the board is done; the planned order is a suggestion, never a lock.
      : anyOrder && portal.kind === 'endpoint' ? 'available' : anyOrder && choice && frontier.complete ? 'completed' : 'locked';
    return { id:portal.id, activityNodeId:portal.activityNodeId, label:portal.label,
      // A Planner-authorized Quest or Boss stop looks like one: its star or crown, and the unlock ceremony.
      kind:activity?.encounter ?? (portal.kind === 'choice' ? 'choice-gate' : portal.kind === 'endpoint' ? (portal.activityNodeId ? 'activity' : 'reward') : portal.kind),
      position:portal.position.landscape, portraitPosition:portal.position.portrait,
      icon:portal.icon, thumbnailUrl:portal.thumbnailUrl ?? activity?.thumbnailUrl, ...(activity?.thumbnailPrompt ? {thumbnailPrompt:activity.thumbnailPrompt} : {}),
      activityId:activity?.activityId ?? activity?.type, state,
      ...(activity ? {target:{laneId:activity.id,skill:activity.id,words:activity.targets},wordRadarConfig:activity.wordRadarConfig} : {}),
      ...(choice ? (state === 'completed' ? {} : {choiceSetId:choice.id,action:{type:'open-choice-set' as const,payloadId:choice.id}}) : portal.activityNodeId ? {action:{type:'launch-activity' as const,payloadId:portal.activityNodeId}} : {}),
      ...(state === 'locked' ? {lock:frontier.complete && portal.activityNodeId ? {reason:'route-not-taken',label:'Not taken'} : {reason:verified ? 'planner-sequence' : 'artifact-not-ready',label:verified ? 'Keep going' : 'Locked'}} : {}),
    };
  });
  // Law 17: a Quest or Boss her path has not reached is off her map, not a padlock; the ceremony reveals it.
  for (const node of nodes) if ((node.kind === 'quest' || node.kind === 'boss') && node.state === 'locked') { node.state = 'hidden'; delete node.lock; hidden.add(node.id); }
  const states = new Map(nodes.map(node => [node.id,node.state]));
  return {schemaVersion:1, definition, boardId:input.boardId,planId:input.planId,childId:input.childId,
    domain:(['spelling','math','reading','science'].includes(input.domain) ? input.domain : 'generic') as import('./adventureBoardJson').AdventureBoardDomain,
    title:definition.title,theme:definition.theme,companion:input.companion,nodes,
    edges:playableEdges(definition,notReady,hidden).map(edge => ({...edge,state:states.get(edge.to) === 'completed' ? 'completed' : states.get(edge.to) === 'available' ? 'available' : 'locked'})),
    choiceSets:choices.map(choice => ({id:choice.id,kind:'baseline-route',title:choice.purpose,options:playable.get(choice.id)!.map(option => {
      const next = journeyFrontier(definition,{...input.selections,[choice.id]:option.id},completed,notReady,input.optional);
      const portal = definition.portals.find(portal => portal.id === next.portalId);
      return {id:option.id,label:option.label,journeyChoiceId:choice.id,journeyOptionId:option.id,
        nodeId:portal?.id,launchNodeId:portal?.activityNodeId,
        state:availableChoices.has(choice.id) ? 'available' : 'locked',
        experimentId:choice.id,choiceSignal:{algorithmFeed:'choicePolicy',traits:[],expectedEvidence:option.hypothesis,preferenceNotMastery:true}};
    })})),
    progress:{currentNodeId:frontier.portalId,completedNodeIds:nodes.filter(node=>node.state==='completed').map(node=>node.id),activeChoiceSetId:frontier.choiceId},
  };
}

/** A new executable board must be explicit. Legacy reading never calls this authoring boundary. */
export function requireBoardDefinition(value: unknown, activityIds: readonly string[]): AdventureBoardDefinition {
  if (!value) throw new Error('board_definition_missing');
  const parsed=adventureBoardDefinitionSchema.safeParse(value);
  if(!parsed.success)throw new Error(`board_definition_invalid:${JSON.stringify(parsed.error.issues)}`);
  const definition=parsed.data;
  const issues = validateBoardDefinition(definition, activityIds);
  if (issues.length) throw new Error(`board_definition_invalid:${JSON.stringify(issues)}`);
  return definition;
}

/** Successors execute the authored outline, not a second topology verdict.
 * Paths already declare the order; edges and portal bindings are mechanical bookkeeping.
 * In an option, the root's shared stops resume once, after that option's segment.
 * This reader never changes an existing published board or chooses an activity/order.
 */
export function readSuccessorBoardDefinition(value:unknown,activities:ReadonlyArray<{nodeId:string;title:string}>):AdventureBoardDefinition {
  if(!value)throw new Error('board_definition_missing');
  // Read educational identity/order separately from the drawing. A missing drawing is not
  // a missing plan; finite artist coordinates are retained even outside the nominal canvas.
  const finitePoint=z.object({x:z.number(),y:z.number()});
  const placements=new Map<string,Partial<PortalPlacement>>();
  const raw=adventureBoardDefinitionSchema.extend({
    portals:z.array(adventureBoardDefinitionSchema.shape.portals.element.extend({position:z.unknown().optional()})).min(1).max(128),
    theme:z.unknown().optional(),edges:z.array(z.unknown()).max(256).default([]),
  }).parse(value);
  const added=new Set<string>();
  const theme=adventureBoardDefinitionSchema.shape.theme.safeParse(raw.theme);
  if(!theme.success)console.log(' 🎮 [board] [theme] [fallback] reason=unreadable-presentation');
  const board:AdventureBoardDefinition={...raw,theme:theme.success?theme.data:{background:DEFAULT_THEME_PRESET.background,palette:DEFAULT_THEME_PRESET.palette},
    portals:raw.portals.map(portal=>{
      const views=portal.position as Partial<PortalPlacement>|null|undefined;
      // Near-misses are kept and reported; an impossible value (e.g. pixels) gets a playable fallback.
      const plausible=(view:unknown)=>{const read=finitePoint.safeParse(view);return read.success&&[read.data.x,read.data.y].every(value=>value>=-.5&&value<=1.5)?read:{success:false as const};};
      const landscape=plausible(views?.landscape),portrait=plausible(views?.portrait);
      for(const view of [landscape,portrait])if(view.success&&[view.data.x,view.data.y].some(value=>value<0||value>1))console.log(` 🎮 [board] [portal] [off-canvas] portal=${portal.id}`);
      const position={...(landscape.success?{landscape:landscape.data}:{}),...(portrait.success?{portrait:portrait.data}:{})};
      placements.set(portal.id,position);
      if(!landscape.success || !portrait.success){added.add(portal.id);console.log(` 🎮 [board] [portal] [fallback-position] portal=${portal.id}`);}
      return {...portal,position:{landscape:{x:.5,y:.5},portrait:{x:.5,y:.5},...position}};
    }),edges:raw.edges.flatMap(edge=>{
      const parsed=adventureBoardDefinitionSchema.shape.edges.element.extend({controlPoints:z.object({landscape:z.array(finitePoint),portrait:z.array(finitePoint)}).optional()}).safeParse(edge);
      if(!parsed.success){console.log(' 🎮 [board] [connection] [drawing-unreadable] deriving-from-path');return [];}
      return [parsed.data];
    })};
  const inventory=new Map(activities.map(node=>[node.nodeId,node]));
  for(const rows of [board.portals,board.paths,board.choices])if(new Set(rows.map(row=>row.id)).size!==rows.length)throw new Error('successor_journey_unreadable:ambiguous_identity');
  const portals=new Map(board.portals.map(portal=>[portal.id,portal]));
  const root=board.paths.find(path=>path.id===board.rootPathId);
  if(!root?.portalIds.length)throw new Error('successor_journey_unreadable:root_path_missing');
  const shared=new Set(root.portalIds);
  board.paths=board.paths.map(path=>({...path,portalIds:path.portalIds.filter(portalId=>{
    if(path.id!==board.rootPathId&&shared.has(portalId)){
      console.log(` 🎮 [board] [connection] [shared-stop-resumes-on-root] path=${path.id} portal=${portalId}`);return false;
    }
    const existing=portals.get(portalId);
    if(existing){
      if(existing.kind==='activity' || existing.activityNodeId){
        const binding=existing.activityNodeId??(inventory.has(portalId)?portalId:undefined);
        if(!binding || !inventory.has(binding))throw new Error(`successor_journey_unreadable:unresolved_activity:${portalId}`);
        if(!existing.activityNodeId){existing.activityNodeId=binding;console.log(` 🎮 [board] [portal] [bound] portal=${portalId} activity=${binding}`);}
      }
      return true;
    }
    const activity=inventory.get(portalId);
    if(!activity)throw new Error(`successor_journey_unreadable:unresolved_stop:${portalId}`);
    portals.set(portalId,{id:portalId,label:activity.title,kind:'activity',activityNodeId:portalId,position:{landscape:{x:.5,y:.5},portrait:{x:.5,y:.5}}});
    added.add(portalId);
    console.log(` 🎮 [board] [portal] [bound] portal=${portalId} activity=${portalId}`);return true;
  })}));
  for(const path of board.paths)if(path.id!==board.rootPathId && !path.portalIds.length)console.log(` 🎮 [board] [path] [shared-continuation] path=${path.id}`);
  const referenced=new Set(board.paths.flatMap(path=>path.portalIds));
  for(const [id,portal] of portals)if(!referenced.has(id) && portal.activityNodeId && !inventory.has(portal.activityNodeId)){
    portals.delete(id);
    console.log(` 🎮 [board] [portal] [not-ready] portal=${id} reason=off-path-unknown-activity:${portal.activityNodeId}`);
  }
  // Derive connections from that one order, retaining the artist's existing presentation.
  const journey=adventureJourneySchema.parse({...journeyFromBoardDefinition({...board,portals:[...portals.values()]}),edges:undefined});
  const executions=journeyExecutions(journey);
  for(const activity of activities)if(!executions.some(execution=>execution.activityNodeIds.includes(activity.nodeId)))console.log(` 🎮 [board] [portal] [unreachable] activity=${activity.nodeId}`);
  for(const execution of executions){
    if(new Set(execution.activityNodeIds).size!==execution.activityNodeIds.length)throw new Error('successor_journey_unreadable:repeated_measurement_identity');
    if(portals.get(execution.portalIds[0])?.kind!=='start')console.log(` 🎮 [board] [path] [start-missing] route=${execution.id}`);
    if(portals.get(execution.portalIds.at(-1)!)?.kind!=='endpoint')console.log(` 🎮 [board] [path] [endpoint-missing] route=${execution.id}`);
  }
  const fallback=layoutJourney(journey).positions;
  return {...board,portals:[...portals.values()].map(portal=>added.has(portal.id)?{...portal,position:{...fallback[portal.id],...placements.get(portal.id)}}:portal),
    edges:journey.edges.map(edge=>board.edges.find(authored=>authored.from===edge.from&&authored.to===edge.to)??edge)};
}
/** Read only the Creator's presentation; the frozen semantic journey remains authoritative. */
export function assembleAuthoredBoardDefinition(journey:AdventureJourneyDefinition,value:unknown):AdventureBoardDefinition {
 const drawing=value && typeof value==='object'?value as Record<string,unknown>:{};
 const portals=Array.isArray(drawing.portals)?drawing.portals as Array<Record<string,unknown>>:[];
 const edges=Array.isArray(drawing.edges)?drawing.edges as Array<Record<string,unknown>>:[];
 return readSuccessorBoardDefinition({...journey,theme:drawing.theme,
  portals:journey.portals.map(portal=>{const visual=portals.find(row=>row?.id===portal.id);return {...portal,position:visual?.position,...(typeof visual?.icon==='string'?{icon:visual.icon}:{}),...(typeof visual?.thumbnailUrl==='string'?{thumbnailUrl:visual.thumbnailUrl}:{})};}),
  edges:journey.edges.map(edge=>{const visual=edges.find(row=>row?.id===edge.id);return {...edge,...(visual?.style?{style:visual.style}:{}),...(visual?.controlPoints?{controlPoints:visual.controlPoints}:{})};}),
 },journey.portals.flatMap(portal=>portal.activityNodeId?[{nodeId:portal.activityNodeId,title:portal.label}]:[]));
}

/** Tool schemas tell the author positions are fractions of the safe area; stored boards stay tolerant. */
function boundCoordinates<T>(schema:T):T {
  const walk=(node:any):void=>{
    if(!node||typeof node!=='object')return;
    if(node.properties?.x?.type==='number'&&node.properties?.y?.type==='number'){
      for(const axis of ['x','y'])Object.assign(node.properties[axis],{minimum:0,maximum:1});
      node.description='Fraction of the safe composition area, from 0 to 1 (not pixels).';
    }
    for(const value of Object.values(node))walk(value);
  };
  walk(schema);
  return schema;
}
export const BOARD_DEFINITION_TOOL_SCHEMA = boundCoordinates(z.toJSONSchema(authoredBoardDefinitionSchema, {io:'input'}));
export const COMPOSITION_TOOL_SCHEMA = boundCoordinates(z.toJSONSchema(adventureCompositionSchema, {io:'input'}));
export const BOARD_CANVAS_AUTHORING_CONSTRAINTS = `At 1280x720 its safe composition area is 980x400 pixels; at 768x1024 it is 608x714. Portal controls are 116 pixels wide. Their height depends on wrapped labels and status text; it can exceed 186 pixels. Positions are fractions from 0 to 1 of this safe area, not pixels; reserve separation for the full labeled control.`;

export const BOARD_AUTHORING_INSTRUCTION = `Author boardDefinition as the immutable journey. Bind activity portals to canonical inventory IDs. An endpoint may bind the final activity; an unbound endpoint marks completion after the preceding activities. Start and choice portals cannot bind activities. Portal IDs are presentation identities: the same activity may appear on alternative paths with distinct portal IDs, and those alternatives may order shared activities differently. The root path is the shared sequence; each choice inserts the selected option path then resumes its parent's remaining sequence. Declare every connection, all labels, positions and optional edge control points for both landscape and portrait. Use the available canvas thoughtfully with readable spacing and coherent direction. Sunny's visual brief: an inviting illustrated adventure world, vivid portals, animated dashed or glow paths, a readable left-to-right journey and separately composed portrait. Available Grok artwork: /generated/adventure-board-demo/silent-letter-world.jpeg; use this image or other available illustrated artwork, not a plain gradient. Choose readable text. After independent evaluation, on Teaching boards only, use the available catalog for varied practice addressing her gaps; activity count remains your decision. For that Teaching journey, consider learn first versus play first through shared activities, converging on the check. Background values must be executable image URLs or CSS, not symbolic names. ${BOARD_CANVAS_AUTHORING_CONSTRAINTS} Give a meaningful choice when academically valid alternatives exist; otherwise state singlePathReason. Code must not invent a route or change your composition. Do not declare readiness, completion or mastery. The Experience Creator implements activities and artwork without changing this journey.`;

/** Education belongs to the Planner; visual constraints are supplied to the Creator. */
export const JOURNEY_AUTHORING_INSTRUCTION = `Author journey as immutable educational intent. Bind activity portals to canonical inventory IDs. Start and choice portals have no activity binding; an endpoint may bind the final activity. Portal IDs identify presentations; alternative sequences may reuse canonical activities with distinct portals. The root path is the shared opening; a choice inserts its selected path then resumes the parent path. Declare labels, ordered paths, option purposes and engagement hypotheses. Give a meaningful choice when academically valid alternatives exist; otherwise explain singlePathReason. After independent evaluation, on Teaching boards only, use the catalog for varied practice addressing measured gaps; activity count remains your decision. Connections are derived from those paths; do not author a second edge list. The existing Experience Creator owns visual composition, artwork, palette and geometry. Do not declare readiness, completion or mastery.`;

/** The Planner is the teacher: one sequence, no portals, paths or edges. */
export const JOURNEY_SEQUENCE_INSTRUCTION = `Author journey as one sequence of activity ids from your activities list. opening is what every child plays first, in order. choice is optional: give its purpose, a short label, and two or more options, each with its own label, engagement hypothesis and ordered nodeIds; options may order the same activities differently. closing is what every child plays after the choice, in order. Without a choice, put the whole order in opening and closing and explain singlePathReason. endpointLabel is what she sees when she finishes. Give a meaningful choice when academically valid alternatives exist. Code draws the start, portals, paths and connections from this sequence exactly as written and works out which earlier activities each checkpoint follows; do not author portals, paths, edges or exposure lineage. An activity you do not place in the journey is left off the map. Use the catalog for varied practice addressing measured gaps; activity count remains your decision. A fact about the canvas: the kiosk map is a grid 7 columns wide, so each path from start to finish, counting the start, the choice and the finish, fits in 7 steps; a longer path wraps and crowds the map. The map artist owns artwork, palette and placement. Do not declare readiness, completion or mastery.`;
