import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {chartDownloadFilename,chartDownloadChoices} from '../dist/song-resources.js';

test('names PDF charts using the song title and the selected key',()=>{
 assert.equal(chartDownloadFilename('Amazing Grace','Cm','application/pdf'),'Amazing Grace - Cm.pdf');
 assert.equal(chartDownloadFilename('Élan (Live)','F#m','application/pdf'),'Élan (Live) - F#m.pdf');
});

test('keeps ZIP downloads and removes filesystem separators and reserved characters',()=>{
 assert.equal(chartDownloadFilename('  Song / Reprise: Live?  ','B♭','application/zip'),'Song Reprise Live - B♭.zip');
});

const pdf=(id,name='Chord Chart')=>({id,name,fileType:'pdf'});
const groups=[
 {key:'D',files:[pdf('chords'),pdf('guitar','Guitar Chord Chart'),pdf('piano','Piano/Vocal'),{...pdf('bundle'),fileType:'zip'}]},
 {key:'F',files:[pdf('original')]},
 {key:'D♭m',files:[pdf('minor')]},
 {key:'Db',files:[pdf('major')]}
];
test('capo matches chord PDFs in the shape key without offering other parts or ZIPs',()=>{
 const capo=chartDownloadChoices(groups,'F',3);
 assert.equal(capo.shapeKey,'D');
 assert.deepEqual(capo.files.map(({id,key})=>[id,key]),[['chords','D'],['guitar','D']]);
 assert.equal(chartDownloadFilename('Amazing Grace','F','application/pdf',3,'D'),'Amazing Grace - F (Capo 3, D shapes).pdf');
 assert.equal(chartDownloadChoices(groups,'F',1).files.length,0);
 assert.equal(chartDownloadChoices(groups,'F',0).files[0].id,'original');
});
test('matches equivalent accidentals, keeps minor mode and never picks an unrelated key',()=>{
 assert.deepEqual(chartDownloadChoices(groups,'E minor',3).files.map(f=>f.id),['minor']);
 assert.deepEqual(chartDownloadChoices(groups,'E',3).files.map(f=>f.id),['major']);
 assert.deepEqual(chartDownloadChoices(groups,'G',0).files,[]);
 assert.deepEqual(chartDownloadChoices(groups,'F',13).files,[]);
});
