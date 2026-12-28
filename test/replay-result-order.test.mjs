import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,replay} from '../src/game.mjs';

test('replay result verifies exact scalar fields independent of JSON object member order',()=>{
 const game=new Game({topology:{kind:'rect',width:4,height:4},total:3,seed:'replay-order'});
 game.apply({type:'reveal',id:0});
 const record=game.record();
 const reordered={...record,result:Object.fromEntries(Object.entries(record.result).reverse())};
 assert.deepEqual(replay(JSON.parse(JSON.stringify(reordered))).fingerprint(),game.fingerprint());
 assert.deepEqual(replay(record).fingerprint(),game.fingerprint());
 for(const bad of [{...record.result,remainingSafe:record.result.remainingSafe+1},
  {...record.result,unknown:true},Object.fromEntries(Object.entries(record.result).filter(([key])=>key!=='digest')),
  null,[],{...record.result,remainingSafe:String(record.result.remainingSafe)}]){
  assert.throws(()=>replay({...record,result:bad}),/outcome does not match/);
 }
});
