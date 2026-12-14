import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentThumbnailIndex,type ThumbnailPosition } from '../../src/shared/ui/thumbnail-navigation.ts';

const grid:ThumbnailPosition[]=[
  {top:0,left:0,width:100},{top:0,left:110,width:100},{top:0,left:220,width:100},
  {top:160,left:0,width:100},{top:161,left:110,width:100},{top:160,left:220,width:100},
  {top:340,left:0,width:100},{top:340,left:110,width:100},
];

test('neutral focus enters the first item; horizontal arrows follow collection order',()=>{
  assert.equal(adjacentThumbnailIndex([], -1,'ArrowDown'),null);
  assert.equal(adjacentThumbnailIndex(grid,-1,'ArrowRight'),0);
  assert.equal(adjacentThumbnailIndex(grid,0,'ArrowLeft'),null);
  assert.equal(adjacentThumbnailIndex(grid,2,'ArrowRight'),3);
  assert.equal(adjacentThumbnailIndex(grid,7,'ArrowRight'),null);
});
test('vertical arrows find the closest column in the adjacent visual row',()=>{
  assert.equal(adjacentThumbnailIndex(grid,1,'ArrowDown'),4);
  assert.equal(adjacentThumbnailIndex(grid,4,'ArrowUp'),1);
  assert.equal(adjacentThumbnailIndex(grid,5,'ArrowDown'),7,'short final row');
  assert.equal(adjacentThumbnailIndex(grid,7,'ArrowDown'),null);
  assert.equal(adjacentThumbnailIndex(grid,2,'ArrowUp'),null);
});
test('list view and variable-width wrapped strips use current geometry',()=>{
  const list=grid.map((p,i)=>({...p,left:0,top:i*200}));
  assert.equal(adjacentThumbnailIndex(list,3,'ArrowDown'),4);
  assert.equal(adjacentThumbnailIndex(list,3,'ArrowUp'),2);
  const wrapped=[{top:0,left:0,width:80},{top:0,left:90,width:130},{top:120,left:0,width:160},{top:120,left:170,width:50}];
  assert.equal(adjacentThumbnailIndex(wrapped,1,'ArrowDown'),3);
});
