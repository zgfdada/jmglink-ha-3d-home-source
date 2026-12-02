import {a as React} from '../vendor/react.js';
import {community, wechatSupportQr} from './project-community.js';

export function ProjectAbout() {
  const numberInput = React.useRef(null);
  const [notice, setNotice] = React.useState('');

  async function copyGroupNumber() {
    try {
      await navigator.clipboard.writeText(community.number);
    } catch {
      // 局域网 HTTP 和部分 HA 内嵌页只能通过选区复制。
      numberInput.current.focus();
      numberInput.current.select();
      try {
        if (!document.execCommand('copy')) throw new Error();
      } catch {
        setNotice('已选中群号，可使用系统复制功能。');
        return;
      }
    }
    setNotice('群号已复制');
  }

  return <section className="project-about">
    <div>
      <h2>3DHome 官方版本免费使用</h2>
      <p>本定制版由图哥维护，下载、安装、使用和更新均免费。</p>
      <a className="project-install-link" href={community.install} target="_blank" rel="noopener noreferrer">前往 GitHub 官方安装仓库 ↗</a>
    </div>
    <div className="sys-card project-community-card">
      <div>
        <h3>{community.name}</h3>
        <p>用 QQ 扫码，或搜索群号加入。</p>
        <div className="project-group-number">
          <label htmlFor="project-qq-number">QQ群号</label>
          <input id="project-qq-number" ref={numberInput} readOnly value={community.number} />
          <button type="button" onClick={copyGroupNumber}>复制群号</button>
        </div>
        <small role="status">{notice}</small>
      </div>
      <img src={community.qr} alt="图哥的小匣子交流群 QQ 入群二维码" width="140" height="140" />
    </div>
    <div className="sys-card project-community-card">
      <div>
        <h3>为爱发电</h3>
        <p>如果 3DHome 对你有帮助，可以用微信扫码支持图哥继续开发。赞赏完全自愿。</p>
      </div>
      <img src={wechatSupportQr} alt="为爱发电 · 微信赞赏收款码" width="140" height="140" />
    </div>
  </section>;
}
