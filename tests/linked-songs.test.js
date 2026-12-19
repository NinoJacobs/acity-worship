import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../dist/model.js';
import {applyCommand} from '../server/domain.js';
import {notificationEvents} from '../server/notification-events.js';

function fixture(){
 const state=seed();
 state.songs=['a','b'].map(id=>({id,title:id,key:'G'}));
 for(const s of state.services){
  s.published=true;
  s.slots=[{role:'lead',userId:'luke',status:'accepted'}];
 }
 state.services[0].setlist=[{...state.songs[0],serviceKey:'F'}];
 return state;
}
const command=(n,options)=>({revision:0,type:'setlist',payload:{serviceId:'service-'+n,songIds:[],...options}});
const save=(state,n,options,user='maya')=>applyCommand(state,user,command(n,options));
const link={scope:'link',sourceId:'service-1'};
test('linked practice and services share ordered songs and keys in both directions',()=>{
 let s=fixture();
 s.services[0].eventType='practice';
 s=save(s,2,link);
 assert.equal(s.services[1].setlist[0].serviceKey,'F');
 s=save(s,3,{scope:'link',sourceId:'service-2'});
 const edit={scope:'all',songIds:['b','a'],songKeys:{a:'D',b:'Am'}};
 const after=save(s,2,edit);
 for(const t of after.services)assert.deepEqual(t.setlist.map(x=>[x.id,x.serviceKey]),[['b','Am'],['a','D']]);
 assert.equal(after.songs[0].key,'G');
 assert.equal(notificationEvents(s,after,'maya',command(2,edit),1).length,3);
 s=save(after,3,{scope:'detach',songIds:['a']});
 s=save(s,1,{scope:'all'});
 assert.deepEqual(s.services.map(t=>t.setlist.length),[0,0,1]);
});
test('copy once stays independent even when the songs match',()=>{
 let s=save(fixture(),2,{...link,scope:'copy'});
 s=save(s,1,{songIds:['a'],songKeys:{a:'E'}});
 assert.equal(s.services[1].setlist[0].serviceKey,'F');
});
test('linked updates require explicit scope and permission on every service',()=>{
 let s=fixture();
 s.services[0].published=false;
 for(const scope of ['copy','link'])assert.throws(()=>save(s,2,{...link,scope},'luke'),/available service/);
 s=save(s,2,link);
 assert.throws(()=>save(s,2,{}),/unlink/);
 assert.throws(()=>save(s,2,{scope:'all'},'luke'),/every linked service/);
 s=save(s,2,{scope:'detach'},'luke');
 assert.equal(s.services[0].songGroup,undefined);
 assert.equal(s.services[0].setlist.length,1);
});
