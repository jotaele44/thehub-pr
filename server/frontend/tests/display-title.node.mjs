import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
test('window title uses public application name without jurisdiction suffix',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.equal(html.match(/<title>([^<]+)<\/title>/)?.[1],'TheHub');
});
