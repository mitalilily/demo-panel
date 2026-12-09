import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Drawer,
  Form,
  Input,
} from "antd";
import { ArrowRight, LogOut, MapPin } from "lucide-react";
const FranchisePartnerWorkspace = lazy(
  () => import("../../shared/FranchisePartnerWorkspace"),
);
import LogisticsWorld from "../../shared/LogisticsWorld";
import { Fields, type Row } from "../../shared/PortalKit";
import { api, refresh, setToken } from "./api";
import "../../shared/workspace.css";
import "./style.css";
function Brand() {
  return (
    <span className="franchise-brand">
      <img src="/demo-panel-logo.png" alt="" />
      <span>
        SearchCraft<small>Franchise network</small>
      </span>
    </span>
  );
}
function App() {
  const [partner, setPartner] = useState<Row | null>(null),
    [starting, setStarting] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [apply, setApply] = useState(false),
    [reference, setReference] = useState("");
  useEffect(() => {
    refresh()
      .then(setPartner)
      .catch(() => {})
      .finally(() => setStarting(false));
    const expire = () => {
      setPartner(null);
      setError("Your session expired. Sign in again.");
    };
    window.addEventListener("franchise-session-expired", expire);
    return () =>
      window.removeEventListener("franchise-session-expired", expire);
  }, []);
  return (
    <ConfigProvider
      theme={{
        token: {
          fontFamily: "Manrope UI, sans-serif",
          colorPrimary: "#087c88",
          colorText: "#20313f",
          colorTextSecondary: "#526572",
          borderRadius: 8,
          controlHeight: 42,
          fontSize: 14,
        },
      }}
    >
      {starting ? (
        <div className="network-loading" role="status">
          Opening your workspace…
        </div>
      ) : partner ? (
        <div className="franchise-shell workspace-shell">
          <a href="#main-content" className="skip-to-content">
            Skip to content
          </a>
          <header className="franchise-topbar">
            <Brand />
            <div className="network-actions">
              <span className="franchise-user">{partner.name}</span>
              <Button
                icon={<LogOut size={16} />}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.post("/auth/logout");
                    setToken(null);
                    setPartner(null);
                  } catch {
                    setError("Could not sign out. Try again.");
                  } finally {
                    setBusy(false);
                  }
                }}
                loading={busy}
              >
                Sign out
              </Button>
            </div>
          </header>
          {error && <Alert type="error" message={error} />}
          <div className="franchise-main">
            <Suspense
              fallback={<div role="status">Loading your franchise�</div>}
            >
              <FranchisePartnerWorkspace api={api} />
            </Suspense>
          </div>
          <footer className="franchise-footer">
            SearchCraft Digital · Franchise network
          </footer>
        </div>
      ) : (
        <div className="searchcraft-auth auth-franchise">
          <aside className="auth-showcase">
            <Brand />
            <div className="auth-showcase-story">
              <h2>
                Build your local
                <br />
                shipping network
              </h2>
              <p>
                Your territory, your customers, and a clear view of every
                commission.
              </p>
              <LogisticsWorld />
            </div>
            <footer>
              <MapPin size={18} />
              Local knowledge. Connected deliveries.
            </footer>
          </aside>
          <main className="auth-main">
            <div className="auth-mobile-brand">
              <Brand />
            </div>
            <div className="auth-form auth-form-content">
              <h1>Partner sign-in</h1>
              <p className="auth-description">
                Welcome to your SearchCraft franchise.
              </p>
              <Form
                layout="vertical"
                onFinish={async (v) => {
                  setBusy(true);
                  setError("");
                  try {
                    const r = await api.post("/auth/login", v);
                    setToken(r.data.accessToken);
                    setPartner(r.data.partner);
                  } catch (e: any) {
                    setError(
                      e.response?.data?.error || "Sign-in failed. Try again.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Form.Item
                  name="email"
                  label="Email address"
                  rules={[
                    {
                      required: true,
                      type: "email",
                      message: "Enter your email address",
                    },
                  ]}
                >
                  <Input
                    type="email"
                    autoComplete="username"
                    placeholder="you@company.com"
                  />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="Password"
                  rules={[{ required: true, message: "Enter your password" }]}
                >
                  <Input.Password
                    autoComplete="current-password"
                    placeholder="Enter your password"
                  />
                </Form.Item>
                {error && (
                  <Alert
                    type="error"
                    showIcon
                    message={error}
                    style={{ marginBottom: 18 }}
                  />
                )}
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={busy}
                  icon={<ArrowRight size={17} />}
                >
                  Sign in
                </Button>
              </Form>
              <p className="auth-help">
                Access is provided after your agreement and territory are
                approved. Contact your administrator if you need a password
                reset.
              </p>
              <Button
                onClick={() => {
                  setApply(true);
                  setReference("");
                }}
                block
              >
                Enquire about a franchise
              </Button>
            </div>
            <footer className="auth-footer">
              © {new Date().getFullYear()} SearchCraft Digital
            </footer>
          </main>
        </div>
      )}
      <Drawer
        title="Become a SearchCraft franchise partner"
        open={apply}
        onClose={() => setApply(false)}
        width={680}
        destroyOnClose
        className="network-workspace network-drawer"
      >
        {reference ? (
          <Alert
            type="success"
            showIcon
            message="Your enquiry is with our team"
            description={`Reference ${reference}. We will contact you using the details you supplied.`}
          />
        ) : (
          <>
            <p>
              Tell us where you want to operate and a little about your
              business. Our team will discuss availability, the agreement and
              commission terms.
            </p>
            <Form
              layout="vertical"
              onFinish={async (v) => {
                setBusy(true);
                setError("");
                try {
                  const r = await api.post("/applications", v);
                  setReference(r.data.reference);
                } catch (e: any) {
                  setError(
                    e.response?.data?.error ||
                      "Could not send the enquiry. Try again.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Fields
                fields={[
                  { name: "name", label: "Your name" },
                  { name: "businessName", label: "Business name" },
                  { name: "email", label: "Email", type: "email" },
                  { name: "phone", label: "Phone" },
                  {
                    name: "preferredTerritory",
                    label: "Preferred pincode, district or state",
                  },
                  {
                    name: "experience",
                    label: "Logistics experience",
                    type: "textarea",
                    required: false,
                  },
                  {
                    name: "message",
                    label: "Anything else we should know?",
                    type: "textarea",
                    required: false,
                  },
                ]}
              />
              <Form.Item
                name="contactConsent"
                valuePropName="checked"
                rules={[
                  {
                    validator: (_, v) =>
                      v
                        ? Promise.resolve()
                        : Promise.reject(
                            new Error("Confirm we may contact you"),
                          ),
                  },
                ]}
              >
                <Checkbox>
                  I agree to be contacted about this franchise enquiry.
                </Checkbox>
              </Form.Item>
              {error && (
                <Alert
                  type="error"
                  message={error}
                  style={{ marginBottom: 16 }}
                />
              )}
              <Button type="primary" htmlType="submit" loading={busy}>
                Send enquiry
              </Button>
            </Form>
          </>
        )}
      </Drawer>
    </ConfigProvider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
