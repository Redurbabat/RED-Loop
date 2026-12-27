import {lstatSync} from 'node:fs';

// Windows realpath strings retain the caller's drive-letter spelling. Compare
// the actual volume/file ID instead of lowercasing paths (which would also
// conflate distinct directories on case-sensitive filesystems).
export function directoryIdentity(path) {
  const stat=lstatSync(path,{bigint:true});
  if(!stat.isDirectory()||stat.isSymbolicLink()||stat.ino===0n)throw Error('Stable real directory identity required.');
  return stat.dev.toString()+':'+stat.ino.toString();
}
export function sameDirectory(left,right) {
  try{return directoryIdentity(left)===directoryIdentity(right);}catch{return false;}
}
