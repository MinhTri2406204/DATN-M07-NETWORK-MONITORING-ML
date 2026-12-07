import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { authApi } from "../api/api";
import { useAuth } from "../context/AuthContext";

export default function LoginPage() {
  const { user, login, bootstrap } = useAuth();
  const [setupRequired, setSetupRequired] = useState(false);
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    authApi.status().then((result) => setSetupRequired(result.setup_required)).catch((err) => setError(err.message)).finally(() => setChecking(false));
  }, []);

  if (user) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await (setupRequired ? bootstrap({ username, password }) : login({ username, password }));
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return <main className="login-page">
    <section className="login-panel">
      <div className="login-brand"><span>NM</span><div><strong>Network Monitoring AI</strong><small>DATN M07</small></div></div>
      <h1>{setupRequired ? "Tạo quản trị viên đầu tiên" : "Đăng nhập"}</h1>
      <p>{setupRequired ? "Tài khoản đầu tiên sẽ có quyền quản trị hệ thống." : "Sử dụng tài khoản được quản trị viên cấp."}</p>
      {error && <div className="form-error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <div className="field"><label htmlFor="login-username">Tên đăng nhập</label><input id="login-username" value={username} onChange={(event) => setUsername(event.target.value)} minLength="3" autoComplete="username" required /></div>
        <div className="field"><label htmlFor="login-password">Mật khẩu</label><input id="login-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength="8" autoComplete={setupRequired ? "new-password" : "current-password"} required /></div>
        <button className="button button--primary login-submit" type="submit" disabled={checking || submitting}>{checking ? "Đang kiểm tra..." : submitting ? "Đang xử lý..." : setupRequired ? "Tạo tài khoản admin" : "Đăng nhập"}</button>
      </form>
    </section>
  </main>;
}
