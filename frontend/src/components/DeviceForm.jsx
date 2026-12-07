import { useEffect, useRef, useState } from "react";
import StatusBadge from "./StatusBadge";

function valuesFromDevice(device) {
  return {
    name: device?.name || "",
    ip_address: device?.ip_address || "",
    device_type: device?.device_type || "router",
    location: device?.location || "",
    description: device?.description || "",
    os_type: device?.os_type || "mikrotik",
    snmp_community: "",
    interface_name: device?.interface_name || "",
    monitoring_enabled: device?.monitoring_enabled ?? true,
  };
}

export default function DeviceForm({ device, isOpen = true, onSubmit, onCancel, onSubmittingChange }) {
  const deviceId = device?.id ?? "new";
  const [values, setValues] = useState(() => valuesFromDevice(device));
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setValues(valuesFromDevice(device)); setErrors({}); setSubmitError("");
  }, [deviceId, isOpen]);

  const change = (event) => {
    const { name, value, type, checked } = event.target;
    setValues((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    const payload = {
      ...values,
      name: values.name.trim(), ip_address: values.ip_address.trim(),
      location: values.location.trim() || null,
      description: values.description.trim() || null,
      interface_name: values.interface_name.trim() || null,
      snmp_community: values.snmp_community.trim(),
    };
    const nextErrors = {};
    if (!payload.name) nextErrors.name = "Vui lòng nhập tên thiết bị.";
    if (!payload.ip_address) nextErrors.ip_address = "Vui lòng nhập địa chỉ IPv4 hoặc IPv6.";
    if (!device && !payload.snmp_community) nextErrors.snmp_community = "Vui lòng nhập SNMP community.";
    if (device && !payload.snmp_community) delete payload.snmp_community;
    if (Object.keys(nextErrors).length) { setErrors(nextErrors); return; }
    submittingRef.current = true; setSubmitting(true); onSubmittingChange?.(true); setSubmitError("");
    try { await onSubmit(device ? payload : { ...payload, status: "unknown" }); }
    catch (error) { setSubmitError(error.message); }
    finally { submittingRef.current = false; setSubmitting(false); onSubmittingChange?.(false); }
  };

  return <form className="device-form" onSubmit={submit} noValidate>
    {submitError && <div className="form-error" role="alert">{submitError}</div>}
    <div className="form-grid">
      <div className="field"><label htmlFor="device-name">Tên thiết bị *</label><input id="device-name" name="name" value={values.name} onChange={change} maxLength="100" />{errors.name && <span className="field-error">{errors.name}</span>}</div>
      <div className="field"><label htmlFor="device-ip">Địa chỉ IP *</label><input id="device-ip" name="ip_address" value={values.ip_address} onChange={change} maxLength="45" placeholder="10.0.3.254" spellCheck="false" />{errors.ip_address && <span className="field-error">{errors.ip_address}</span>}</div>
      <div className="field"><label htmlFor="device-type">Loại thiết bị</label><select id="device-type" name="device_type" value={values.device_type} onChange={change}><option value="router">Router</option><option value="switch">Switch</option><option value="firewall">Firewall</option><option value="server">Server</option><option value="other">Khác</option></select></div>
      <div className="field"><label htmlFor="device-os">Hệ điều hành SNMP</label><select id="device-os" name="os_type" value={values.os_type} onChange={change}><option value="mikrotik">MikroTik RouterOS</option><option value="asa">Cisco ASA</option><option value="ios">Cisco IOS</option></select></div>
      <div className="field"><label htmlFor="device-community">SNMP community {!device && "*"}</label><input id="device-community" name="snmp_community" type="password" value={values.snmp_community} onChange={change} autoComplete="new-password" placeholder={device ? "Để trống nếu không đổi" : "public"} />{errors.snmp_community && <span className="field-error">{errors.snmp_community}</span>}</div>
      <div className="field"><label htmlFor="device-interface">Interface giám sát</label><input id="device-interface" name="interface_name" value={values.interface_name} onChange={change} placeholder="eth1, ether1 hoặc inside" /></div>
      <div className="field"><label htmlFor="device-location">Vị trí</label><input id="device-location" name="location" value={values.location} onChange={change} maxLength="150" placeholder="Phòng máy chủ" /></div>
      <div className="field field--wide"><label htmlFor="device-description">Mô tả</label><textarea id="device-description" name="description" value={values.description} onChange={change} maxLength="1000" rows="3" /></div>
    </div>
    <label className="checkbox-field"><input name="monitoring_enabled" type="checkbox" checked={values.monitoring_enabled} onChange={change} /> Collector theo dõi thiết bị này</label>
    {device && <div className="field"><span className="field-label">Trạng thái do hệ thống xác định</span><StatusBadge status={device.status} /></div>}
    <div className="modal-actions"><button className="button button--secondary" type="button" onClick={onCancel} disabled={submitting}>Hủy</button><button className="button button--primary" type="submit" disabled={submitting}>{submitting ? "Đang lưu..." : device ? "Lưu thay đổi" : "Thêm thiết bị"}</button></div>
  </form>;
}
