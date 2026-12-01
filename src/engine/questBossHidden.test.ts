import {describe,it,expect} from 'vitest';
import * as board from '../shared/adventureBoardDefinition';
import {linearJourneyFixture} from '../scripts/fixtures/authoredJourney';

// AGENTS.md Law 17 (owner 2026-11-05, again 2026-12-01): she never sees a Quest or Boss before her path reaches it.
// It appears through the unlock ceremony, never as a padlock. Human caught it: Reina's map showed a locked Boss at
// the end of board 11. The logs could not show it: a locked stop is an ordinary state, so nothing was logged as wrong.
// The lab missed it: a73c99ee moved the rule into the ceremony ("plays the first time she sees it") and tested
// only the ceremony, so no test asserted the Boss was absent before her path reached it.
const definition=()=>linearJourneyFixture(['a','b','boss']) as board.AdventureBoardDefinition;
const render=(completedNodeIds:string[])=>board.renderBoardDefinition(definition(),{boardId:'board',planId:'plan',childId:'synthetic',domain:'math',
  activities:['a','b','boss'].map(id=>({id,verified:true,state:completedNodeIds.includes(id)?'completed':'ready',...(id==='boss'?{encounter:'boss' as const}:{})})),completedNodeIds});
const bossNode=(rendered:ReturnType<typeof render>)=>rendered.nodes.find(node=>node.activityNodeId==='boss')!;

describe('a Quest or Boss her path has not reached is not on her map',()=>{
 it('is hidden, with no padlock and no path drawn to it, while earlier stops are unfinished',()=>{
  const rendered=render(['a']);
  expect(bossNode(rendered).state).toBe('hidden');
  expect(rendered.nodes.filter(node=>node.kind==='boss'||node.kind==='quest').filter(node=>node.state==='locked')).toEqual([]);
  expect(rendered.edges.filter(edge=>edge.to===bossNode(rendered).id||edge.from===bossNode(rendered).id)).toEqual([]);
 });

 it('appears, ready to play, once her path reaches it',()=>{
  expect(bossNode(render(['a','b'])).state).toBe('available');
 });
});
