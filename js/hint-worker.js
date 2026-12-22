import { findWayOut } from './hints.js';
onmessage = ({ data }) => postMessage({ id: data.id, ...findWayOut(data.level, data.poses, data.loose) });
