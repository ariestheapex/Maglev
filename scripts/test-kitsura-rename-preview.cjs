const assert=require('node:assert/strict');
const {renamePlan}=require(process.argv[2]);
assert.deepEqual(renamePlan(['a.mp3'],['a.mp3'],'Album-'),[{from:'a.mp3',to:'Album-a.mp3',problem:null}]);
assert.equal(renamePlan(['a'],['a','X-A'],'x-')[0].problem,'Name collision');
assert.equal(renamePlan(['a'],['a'],'../')[0].problem,'Invalid filename');
assert.equal(renamePlan(['a'],['a'],'')[0].problem,'No change');
assert.equal(renamePlan(['a'],['a'],'é'.repeat(128))[0].problem,'Invalid filename');
assert.equal(renamePlan(['a','A'],[],'x-')[1].problem,'Name collision');
console.log('PASS: six rename preview checks');
