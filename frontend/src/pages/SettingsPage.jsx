import { useEffect, useState } from "react";
import { authApi, ruleApi } from "../api/api";
import ErrorBanner from "../components/ErrorBanner";
import PageHeader from "../components/PageHeader";
import { useAuth } from "../context/AuthContext";

const METRICS = [
  ["cpu_percent", "CPU (%)"], ["memory_percent", "RAM (%)"],
  ["traffic_in_mbps", "Traffic in (Mbps)"], ["traffic_out_mbps", "Traffic out (Mbps)"],
  ["bandwidth_mbps", "Tổng băng thông (Mbps)"], ["latency_ms", "Độ trễ (ms)"],
  ["packet_loss_percent", "Mất gói (%)"],
];

const emptyRule = { name: "", metric_name: "cpu_percent", warning_threshold: 80, critical_threshold: 95, cooldown_seconds: 300, enabled: true };
const emptyUser = { username: "", password: "", role: "viewer", is_active: true };

export default function SettingsPage() {
  const { user: currentUser } = useAuth();
  const [rules, setRules] = useState([]);
  const [users, setUsers] = useState([]);
  const [ruleForm, setRuleForm] = useState(emptyRule);
  const [userForm, setUserForm] = useState(emptyUser);
  const [editingRule, setEditingRule] = useState(null);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [ruleData, userData] = await Promise.all([ruleApi.list(), authApi.listUsers()]);
      setRules(ruleData); setUsers(userData); setError("");
    } catch (err) { setError(err.message); }
  };
  useEffect(() => { load(); }, []);

  const submitRule = async (event) => {
    event.preventDefault();
    try {
      const payload = { ...ruleForm, warning_threshold: Number(ruleForm.warning_threshold), critical_threshold: Number(ruleForm.critical_threshold), cooldown_seconds: Number(ruleForm.cooldown_seconds) };
      if (editingRule) await ruleApi.update(editingRule, payload); else await ruleApi.create(payload);
      setRuleForm(emptyRule); setEditingRule(null); await load();
    } catch (err) { setError(err.message); }
  };

  const editRule = (rule) => { setEditingRule(rule.id); setRuleForm({ name: rule.name, metric_name: rule.metric_name, warning_threshold: rule.warning_threshold, critical_threshold: rule.critical_threshold, cooldown_seconds: rule.cooldown_seconds, enabled: rule.enabled }); };
  const removeRule = async (rule) => { if (!window.confirm(`Xóa rule “${rule.name}”?`)) return; try { await ruleApi.remove(rule.id); await load(); } catch (err) { setError(err.message); } };

  const submitUser = async (event) => {
    event.preventDefault();
    try { await authApi.createUser(userForm); setUserForm(emptyUser); await load(); }
    catch (err) { setError(err.message); }
  };
  const updateUser = async (user, changes) => { try { await authApi.updateUser(user.id, changes); await load(); } catch (err) { setError(err.message); } };
  const removeUser = async (user) => { if (!window.confirm(`Xóa tài khoản “${user.username}”?`)) return; try { await authApi.removeUser(user.id); await load(); } catch (err) { setError(err.message); } };

  return <div className="page settings-page">
    <PageHeader eyebrow="Quản trị hệ thống" title="Cấu hình" description="Quản lý tài khoản và các ngưỡng cảnh báo vận hành." />
    {error && <ErrorBanner message={error} onRetry={load} />}
    <section className="panel settings-section">
      <div className="section-heading"><div><span className="eyebrow">Cảnh báo</span><h2>Rule theo ngưỡng</h2></div></div>
      <form className="settings-form" onSubmit={submitRule}>
        <div className="field"><label>Tên rule</label><input value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} required /></div>
        <div className="field"><label>Metric</label><select value={ruleForm.metric_name} onChange={(e) => setRuleForm({ ...ruleForm, metric_name: e.target.value })}>{METRICS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div>
        <div className="field"><label>Ngưỡng warning</label><input type="number" min="0" step="0.1" value={ruleForm.warning_threshold} onChange={(e) => setRuleForm({ ...ruleForm, warning_threshold: e.target.value })} required /></div>
        <div className="field"><label>Ngưỡng critical</label><input type="number" min="0" step="0.1" value={ruleForm.critical_threshold} onChange={(e) => setRuleForm({ ...ruleForm, critical_threshold: e.target.value })} required /></div>
        <div className="field"><label>Cooldown (giây)</label><input type="number" min="0" value={ruleForm.cooldown_seconds} onChange={(e) => setRuleForm({ ...ruleForm, cooldown_seconds: e.target.value })} required /></div>
        <label className="checkbox-field"><input type="checkbox" checked={ruleForm.enabled} onChange={(e) => setRuleForm({ ...ruleForm, enabled: e.target.checked })} /> Bật rule</label>
        <div className="settings-form-actions">{editingRule && <button className="button button--secondary" type="button" onClick={() => { setEditingRule(null); setRuleForm(emptyRule); }}>Hủy sửa</button>}<button className="button button--primary" type="submit">{editingRule ? "Lưu rule" : "Thêm rule"}</button></div>
      </form>
      <div className="table-wrap"><table><thead><tr><th>Tên</th><th>Metric</th><th>Warning</th><th>Critical</th><th>Trạng thái</th><th>Hành động</th></tr></thead><tbody>{rules.map((rule) => <tr key={rule.id}><td>{rule.name}</td><td className="mono">{rule.metric_name}</td><td>{rule.warning_threshold}</td><td>{rule.critical_threshold}</td><td>{rule.enabled ? "Đang bật" : "Đang tắt"}</td><td><div className="table-actions"><button className="text-button" onClick={() => editRule(rule)}>Sửa</button><button className="text-button text-button--danger" onClick={() => removeRule(rule)}>Xóa</button></div></td></tr>)}</tbody></table></div>
    </section>

    <section className="panel settings-section">
      <div className="section-heading"><div><span className="eyebrow">Phân quyền</span><h2>Tài khoản</h2></div></div>
      <form className="settings-form settings-form--users" onSubmit={submitUser}>
        <div className="field"><label>Tên đăng nhập</label><input value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} minLength="3" required /></div>
        <div className="field"><label>Mật khẩu ban đầu</label><input type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} minLength="8" required /></div>
        <div className="field"><label>Quyền</label><select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}><option value="viewer">Viewer - chỉ xem</option><option value="admin">Admin - quản trị</option></select></div>
        <button className="button button--primary" type="submit">Thêm tài khoản</button>
      </form>
      <div className="table-wrap"><table><thead><tr><th>Tài khoản</th><th>Quyền</th><th>Hoạt động</th><th>Hành động</th></tr></thead><tbody>{users.map((user) => { const isCurrent = user.id === currentUser?.id; return <tr key={user.id}><td><strong>{user.username}</strong>{isCurrent && <span className="table-secondary">Tài khoản đang dùng</span>}</td><td><select value={user.role} disabled={isCurrent} onChange={(e) => updateUser(user, { role: e.target.value })}><option value="viewer">Viewer</option><option value="admin">Admin</option></select></td><td><label className="checkbox-field"><input type="checkbox" checked={user.is_active} disabled={isCurrent} onChange={(e) => updateUser(user, { is_active: e.target.checked })} /> {user.is_active ? "Có" : "Không"}</label></td><td><button className="text-button text-button--danger" type="button" disabled={isCurrent} onClick={() => removeUser(user)}>Xóa</button></td></tr>; })}</tbody></table></div>
    </section>
  </div>;
}
