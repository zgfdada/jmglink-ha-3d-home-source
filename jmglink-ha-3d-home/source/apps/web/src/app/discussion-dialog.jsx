import {a as React} from '../vendor/react.js';
import './discussion-board.js';
import './system-config.css';

export default function DiscussionDialog({onClose}) {
  const ref=React.useRef(null);
  React.useEffect(()=>{ref.current.showModal();},[]);
  return <dialog className="sys-dialog discussion-dialog" ref={ref} aria-label="需求及建议" onCancel={onClose}>
    <header><strong>需求及建议</strong><button aria-label="关闭需求及建议" onClick={onClose}>×</button></header>
    <discussion-board api="./api/resource-center/discussions" />
  </dialog>;
}
