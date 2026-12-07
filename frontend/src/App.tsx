import { useEffect, useState, useCallback, useRef, type FormEvent, type ReactNode } from 'react';
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  ShoppingCart,
  ReceiptText,
  Wallet,
  ChartNoAxesCombined,
  Users,
  LogOut,
  Search,
  Plus,
  Minus,
  X,
  Check,
  ArrowUpRight,
  RefreshCw,
  Menu,
  UtensilsCrossed,
  CupSoda,
  CreditCard,
  Banknote,
  QrCode,
  Printer,
  Download,
  AlertCircle,
  Leaf,
  ChevronRight,
  Settings2,
  LoaderCircle,
  CheckCircle2,
  History,
  Trash2,
  BookOpen,
  BarChart3,
} from 'lucide-react';
import { api, send, money, date, qty, short, download, ApiError } from './api';

type Row = Record<string, any>;
type Page =
  | 'pos'
  | 'dashboard'
  | 'sales'
  | 'menu'
  | 'inventory'
  | 'purchases'
  | 'expenses'
  | 'receipts'
  | 'reports'
  | 'users';
type Toast = (message: string, error?: boolean) => void;
const pages: { id: Page; label: string; icon: typeof Package; roles: string[] }[] = [
  { id: 'dashboard', label: 'Resumen', icon: LayoutDashboard, roles: ['ADMIN'] },
  { id: 'pos', label: 'Punto de venta', icon: ShoppingBag, roles: ['ADMIN', 'CASHIER'] },
  { id: 'sales', label: 'Ventas', icon: ReceiptText, roles: ['ADMIN', 'CASHIER'] },
  { id: 'inventory', label: 'Inventario', icon: Package, roles: ['ADMIN', 'STOCK'] },
  { id: 'menu', label: 'Carta', icon: BookOpen, roles: ['ADMIN', 'STOCK'] },
  { id: 'purchases', label: 'Compras', icon: ShoppingCart, roles: ['ADMIN', 'STOCK'] },
  { id: 'expenses', label: 'Gastos', icon: Wallet, roles: ['ADMIN'] },
  { id: 'receipts', label: 'Comprobantes', icon: Printer, roles: ['ADMIN', 'CASHIER'] },
  { id: 'reports', label: 'Reportes', icon: ChartNoAxesCombined, roles: ['ADMIN'] },
  { id: 'users', label: 'Usuarios', icon: Users, roles: ['ADMIN'] },
];
function useLoad(path: string) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      setData(await api(path));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload };
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Package size={30} />
      <p>{children}</p>
    </div>
  );
}
function displayQty(value: number | string, unit: string) {
  const n = Number(value) / (unit === 'g' || unit === 'ml' ? 1000 : 1);
  return new Intl.NumberFormat('es-BO', { maximumFractionDigits: 3 }).format(n);
}
function toBaseQty(value: number | string, unit: string) {
  return Number(value) * (unit === 'g' || unit === 'ml' ? 1000 : 1);
}
function unitName(unit: string) {
  return unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : 'unidad';
}
function ProductPhoto({
  src,
  alt,
  className,
  fallback,
}: {
  src?: string | null;
  alt: string;
  className: string;
  fallback: ReactNode;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return src && !broken ? (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  ) : (
    <div className={className + ' product-photo-fallback'} role="img" aria-label={alt}>
      {fallback}
    </div>
  );
}
function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="error">
      <AlertCircle size={18} />
      <span>{message}</span>
      {retry && <button onClick={retry}>Reintentar</button>}
    </div>
  );
}
function Loading() {
  return (
    <div className="empty">
      <LoaderCircle className="spin" />
      <p>Cargando información…</p>
    </div>
  );
}
function Badge({ status }: { status: string }) {
  return (
    <span
      className={
        'badge ' +
        (['CONFIRMED', 'COMPLETED', 'CONSUMED'].includes(status)
          ? 'green'
          : status === 'REJECTED'
            ? 'red'
            : 'amber')
      }
    >
      {(
        {
          CONFIRMED: 'Confirmada',
          PENDING: 'En proceso',
          COMPLETED: 'Completada',
          REJECTED: 'Rechazada',
          CANCELLED: 'Anulada',
        } as Row
      )[status] ?? status}
    </span>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="icon-button" onClick={close} aria-label="Cerrar">
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Submit({ busy, label = 'Guardar' }: { busy: boolean; label?: string }) {
  return (
    <button className="primary" type="submit" disabled={busy}>
      {busy ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}{' '}
      {busy ? 'Guardando…' : label}
    </button>
  );
}
function Table({
  columns,
  rows,
  empty = 'Todavía no hay registros.',
}: {
  columns: { label: string; cell: (r: Row) => ReactNode }[];
  rows: Row[];
  empty?: string;
}) {
  return rows.length ? (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={
                r.sale_id ??
                r.purchase_id ??
                r.receipt_id ??
                r.expense_id ??
                r.ingredient_id ??
                r.user_id ??
                i
              }
            >
              {columns.map((c) => (
                <td key={c.label}>{c.cell(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>{empty}</Empty>
  );
}
function Title({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="actions">{actions}</div>
    </div>
  );
}

function Login({ done }: { done: (user: Row) => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      const result = await send('/auth/login', {
        username: f.get('username'),
        password: f.get('password'),
      });
      sessionStorage.setItem('usnack-token', result.access_token);
      done(result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <section className="login-brand">
        <div className="brand">
          <span className="brand-symbol">
            <UtensilsCrossed />
          </span>
          USnack<span className="brand-dot">.</span>
        </div>
        <div>
          <span className="eyebrow">HECHO PARA TU DÍA A DÍA</span>
          <h1>
            Todo en orden.
            <br />
            Listos para servir.
          </h1>
          <p>
            Tu negocio, desde la primera compra
            <br />
            hasta la última venta del día.
          </p>
          <div className="login-stamp">
            <Leaf size={30} />
            <span>
              BUENA COMIDA.
              <br />
              BUENA GESTIÓN.
            </span>
          </div>
        </div>
        <small>GESTIÓN DE VENTAS · BOLIVIA</small>
      </section>
      <section className="login-form">
        <span className="eyebrow">BIENVENIDO A USNACK</span>
        <h2>Abre tu espacio de trabajo</h2>
        <p>Ingresa con tu cuenta para comenzar.</p>
        <form onSubmit={login}>
          <Field label="Usuario">
            <input
              name="username"
              autoComplete="username"
              required
              autoFocus
              placeholder="Tu usuario"
            />
          </Field>
          <Field label="Contraseña">
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="Tu contraseña"
            />
          </Field>
          {error && <ErrorBox message={error} />}
          <Submit busy={busy} label="Ingresar" />
        </form>
        <small>Acceso exclusivo para el equipo del negocio.</small>
      </section>
    </div>
  );
}

function POS({ toast, openReceipt }: { toast: Toast; openReceipt: (id: string) => void }) {
  const { data, error, loading, reload } = useLoad('/inventory/products');
  const [search, setSearch] = useState(''),
    [category, setCategory] = useState('Todos'),
    [cart, setCart] = useState<Row[]>([]),
    [method, setMethod] = useState('CASH'),
    [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{ key: string; body: Row } | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('usnack-checkout') ?? 'null');
    } catch {
      return null;
    }
  });
  const [pending, setPending] = useState<string | null>(null),
    [success, setSuccess] = useState<Row | null>(null);
  const total =
    cart.reduce(
      (sum, item) => sum + Math.round(Number(item.current_price) * 100) * item.quantity,
      0
    ) / 100;
  const beverages = (p: Row) => p.category_code === 'DRINK';
  const products = (data ?? []).filter(
    (p: Row) =>
      p.sellable &&
      p.name.toLowerCase().includes(search.toLowerCase()) &&
      (category === 'Todos' || (category === 'Bebidas') === beverages(p))
  );
  const frozen = busy || !!attempt;
  function add(p: Row) {
    if (frozen) return;
    setSuccess(null);
    setCart((c) => {
      const current = c.find((i) => i.product_id === p.product_id);
      if (p.available !== null && (current?.quantity ?? 0) >= p.available) {
        toast('No hay más unidades disponibles.', true);
        return c;
      }
      return current
        ? c.map((i) => (i.product_id === p.product_id ? { ...i, quantity: i.quantity + 1 } : i))
        : [...c, { ...p, quantity: 1 }];
    });
  }
  function change(id: string, delta: number) {
    if (frozen) return;
    setCart((c) =>
      c
        .map((i) => {
          if (i.product_id !== id) return i;
          const quantity = i.quantity + delta;
          return {
            ...i,
            quantity: i.available === null ? quantity : Math.min(quantity, i.available),
          };
        })
        .filter((i) => i.quantity > 0)
    );
  }
  async function checkout() {
    let current = attempt;
    if (!current) {
      current = {
        key: crypto.randomUUID(),
        body: {
          items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
          payment_method: method,
        },
      };
      setAttempt(current);
      sessionStorage.setItem('usnack-checkout', JSON.stringify(current));
    }
    setBusy(true);
    try {
      const result = await send('/sales/checkout', current.body, current.key);
      if (result.status === 'COMPLETED') {
        finish(result.result);
      } else {
        setPending(current.key);
        toast('Venta en proceso. Conservamos la operación para evitar duplicados.');
      }
    } catch (e) {
      if (e instanceof ApiError && [409, 422].includes(e.status)) {
        setAttempt(null);
        sessionStorage.removeItem('usnack-checkout');
      }
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  function finish(result: Row) {
    setSuccess(result);
    setCart([]);
    setAttempt(null);
    setPending(null);
    sessionStorage.removeItem('usnack-checkout');
    void reload();
    toast('Venta registrada y comprobante generado.');
  }
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(async () => {
      try {
        const result = await api(`/sales/operations/${pending}`);
        if (result.status === 'COMPLETED') finish(result.result);
        if (result.status === 'REJECTED') {
          setPending(null);
          setAttempt(null);
          sessionStorage.removeItem('usnack-checkout');
          toast(result.last_error, true);
        }
      } catch {
        /* Keep the durable operation, let the operator retry. */
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [pending]);
  return (
    <>
      <Title
        eyebrow="AQUÍ COMIENZA UNA BUENA VENTA"
        title="Punto de venta"
        subtitle="Elige los productos y registra el cobro."
        actions={
          <button className="secondary" onClick={() => void reload()}>
            <RefreshCw size={16} />
            Actualizar catálogo
          </button>
        }
      />
      <div className="pos-layout">
        <section>
          <div className="catalog-toolbar">
            <label className="search">
              <Search size={18} />
              <input
                aria-label="Buscar productos"
                placeholder="Buscar un producto…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="tabs">
              {['Todos', 'Comidas', 'Bebidas'].map((c) => (
                <button
                  key={c}
                  className={category === c ? 'active' : ''}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          {error && <ErrorBox message={error} retry={reload} />}
          <div className="section-label">
            <span>CATÁLOGO DISPONIBLE</span>
            <span>{products.length} productos</span>
          </div>
          {loading && !data ? (
            <Loading />
          ) : (
            <div className="product-grid">
              {products.map((p: Row, index: number) => (
                <button
                  key={p.product_id}
                  className={'product-card tone-' + (index % 4)}
                  disabled={(p.available !== null && p.available <= 0) || frozen}
                  onClick={() => add(p)}
                >
                  <div className="product-art">
                    <ProductPhoto
                      src={p.image_url}
                      alt={p.name}
                      className="pos-product-photo"
                      fallback={
                        beverages(p) ? (
                          <CupSoda size={44} strokeWidth={1.3} />
                        ) : (
                          <UtensilsCrossed size={44} strokeWidth={1.3} />
                        )
                      }
                    />
                    <span className="product-add">
                      <Plus size={18} />
                    </span>
                  </div>
                  <div className="product-info">
                    <small>
                      {beverages(p)
                        ? 'BEBIDA'
                        : p.category_code === 'OTHER'
                          ? 'OTRO'
                          : 'DE LA COCINA'}
                    </small>
                    <h3>{p.name}</h3>
                    <div>
                      <strong>{money(p.current_price)}</strong>
                      <span>
                        {p.available === null
                          ? 'Disponible · control manual'
                          : p.available > 0
                            ? `${p.available} disponibles`
                            : 'Agotado'}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
          {!loading && products.length === 0 && (
            <Empty>No encontramos productos con esa búsqueda.</Empty>
          )}
          <div className="catalog-note">
            <Leaf size={17} />
            <span>
              Las existencias con receta se descuentan automáticamente; el resto se controla
              manualmente.
            </span>
          </div>
        </section>
        <aside className="cart">
          <div className="cart-head">
            <div>
              <h2>Pedido actual</h2>
              <span>{cart.reduce((n, i) => n + i.quantity, 0)} artículos</span>
            </div>
            <ShoppingBag size={23} />
          </div>
          {success ? (
            <div className="sale-success">
              <CheckCircle2 size={44} />
              <h3>¡Venta registrada!</h3>
              <strong>{money(success.total)}</strong>
              <p>El comprobante está listo.</p>
              <button className="secondary" onClick={() => openReceipt(success.receipt_id)}>
                <Printer size={16} />
                Ver comprobante
              </button>
            </div>
          ) : cart.length ? (
            <div className="cart-items">
              {cart.map((i) => (
                <div className="cart-item" key={i.product_id}>
                  <div className="cart-item-top">
                    <strong>{i.name}</strong>
                    <button
                      className="icon-button"
                      aria-label={`Quitar ${i.name}`}
                      disabled={frozen}
                      onClick={() => setCart(cart.filter((c) => c.product_id !== i.product_id))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <small>{money(i.current_price)} por unidad</small>
                  <div className="cart-item-bottom">
                    <div className="stepper">
                      <button
                        aria-label={`Reducir ${i.name}`}
                        disabled={frozen}
                        onClick={() => change(i.product_id, -1)}
                      >
                        <Minus size={13} />
                      </button>
                      <span>{i.quantity}</span>
                      <button
                        aria-label={`Aumentar ${i.name}`}
                        disabled={frozen || (i.available !== null && i.quantity >= i.available)}
                        onClick={() => change(i.product_id, 1)}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    <strong>{money(Number(i.current_price) * i.quantity)}</strong>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="cart-empty">
              <ShoppingBag size={39} strokeWidth={1.2} />
              <h3>Tu pedido empieza aquí</h3>
              <p>
                Selecciona un producto
                <br />
                para agregarlo a la venta.
              </p>
            </div>
          )}
          <div className="cart-checkout">
            <div className="cart-total">
              <span>Total a cobrar</span>
              <strong>{money(total)}</strong>
            </div>
            <span className="field-label">Método de pago</span>
            <div className="payment-methods">
              {[
                { id: 'CASH', label: 'Efectivo', icon: Banknote },
                { id: 'QR', label: 'QR', icon: QrCode },
                { id: 'CARD', label: 'Tarjeta', icon: CreditCard },
              ].map((m) => (
                <button
                  key={m.id}
                  disabled={frozen}
                  onClick={() => setMethod(m.id)}
                  className={method === m.id ? 'selected' : ''}
                >
                  <m.icon size={19} />
                  {m.label}
                </button>
              ))}
            </div>
            {method !== 'CASH' && (
              <p className="small-note">Registra la venta después de verificar el pago.</p>
            )}
            {attempt && !pending && (
              <p className="small-note">
                Hay un intento guardado. Reintenta para consultar o completar esa misma venta.
              </p>
            )}
            {pending ? (
              <div className="pending-box">
                <LoaderCircle className="spin" size={18} />
                Completando venta. Puedes consultar su estado en Ventas.
              </div>
            ) : (
              <button
                className="primary checkout-button"
                onClick={() => void checkout()}
                disabled={busy || (!cart.length && !attempt)}
              >
                {busy ? <LoaderCircle className="spin" size={20} /> : <Check size={20} />}{' '}
                {busy ? 'Registrando…' : attempt ? 'Reintentar la misma venta' : 'Registrar venta'}
              </button>
            )}
            <span className="checkout-caption">Comprobante interno · BOB</span>
          </div>
        </aside>
      </div>
    </>
  );
}

function Dashboard({ navigate }: { navigate: (p: Page) => void }) {
  const { data, error, loading, reload } = useLoad('/reports/summary');
  return (
    <>
      <Title
        eyebrow="UNA MIRADA A TU NEGOCIO"
        title="Resumen del negocio"
        subtitle="Ventas de hoy, tendencias, productos más pedidos y movimientos del establecimiento."
        actions={
          <button className="secondary" onClick={() => void reload()}>
            <RefreshCw size={16} />
            Actualizar
          </button>
        }
      />
      {error ? (
        <ErrorBox message={error} retry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="overview-banner">
              <div>
                <span className="eyebrow">HOY EN USNACK</span>
                <h2>Así marcha tu negocio.</h2>
                <p>Consulta qué se vende y cómo evoluciona cada día.</p>
                <button onClick={() => navigate('pos')}>
                  Ir al punto de venta <ArrowUpRight size={18} />
                </button>
              </div>
              <div className="overview-total">
                <small>VENTAS DE HOY</small>
                <strong>{money(data.today_sales)}</strong>
                <span>{data.today_count} operaciones confirmadas</span>
              </div>
            </div>
            <div className="stats">
              <Stat
                label="Ventas acumuladas"
                value={money(data.total_sales)}
                icon={<ShoppingBag />}
              />
              <Stat
                label="Compras de insumos"
                value={money(data.total_purchases)}
                icon={<ShoppingCart />}
              />
              <Stat
                label="Gastos operativos"
                value={money(data.total_expenses)}
                icon={<Wallet />}
              />
              <Stat
                label="Ventas confirmadas"
                value={String(data.sales_count)}
                icon={<ReceiptText />}
              />
            </div>
            <BusinessCharts data={data} />
            <div className="panel">
              <div className="panel-title">
                <h2>Ventas recientes</h2>
                <button className="text-button" onClick={() => navigate('sales')}>
                  Abrir historial <ChevronRight size={16} />
                </button>
              </div>
              <SalesTable rows={(data.recent_sales ?? []).slice(0, 5)} />
            </div>
            <p className="small-note">
              {data.sync.length
                ? 'Reportes actualizados: ' + date(data.sync[0].synced_at)
                : 'La primera sincronización se está preparando.'}{' '}
              · Compras y gastos son egresos operativos registrados, no una utilidad contable.
            </p>
          </>
        )
      )}
    </>
  );
}
function Stat({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <div className="stat">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="stat-icon">{icon}</div>
    </div>
  );
}
function BusinessCharts({ data }: { data: Row }) {
  const [range, setRange] = useState('90d');
  const weeks: Row[] = data.weekly_sales ?? [],
    days: Row[] = data.daily_sales ?? [];
  const payments: Row[] = data.payment_totals ?? [],
    paymentMax = Math.max(1, ...payments.map((p) => Number(p.total)));
  const products: Row[] = data.top_products ?? [],
    productMax = Math.max(1, ...products.map((p) => Number(p.quantity)));
  const selectedDays: Row[] = range === '90d' ? weeks : days,
    maxDaily = Math.max(1, ...selectedDays.map((d) => Number(d.sales)));
  return (
    <>
      <div className="chart-tools">
        <div className="tabs chart-range" aria-label="Periodo del gráfico">
          <button className={range === '7d' ? 'active' : ''} onClick={() => setRange('7d')}>
            7 días
          </button>
          <button className={range === '90d' ? 'active' : ''} onClick={() => setRange('90d')}>
            3 meses
          </button>
        </div>
      </div>
      <section className="decision-grid" aria-label="Indicadores para decisiones">
        <div className="chart-panel trend-panel">
          <div className="chart-heading">
            <div>
              <span className="eyebrow">
                {range === '90d' ? 'ÚLTIMAS 13 SEMANAS' : 'ÚLTIMOS 7 DÍAS'}
              </span>
              <h2>{range === '90d' ? 'Tendencia de ventas' : 'Ventas por día'}</h2>
              <p className="chart-caption">
                {range === '90d'
                  ? 'Compara el ritmo de ventas semana a semana.'
                  : 'Revisa cuánto se vendió cada día.'}
              </p>
            </div>
            <BarChart3 size={20} />
          </div>
          {range === '90d' ? (
            <WeeklyTrend weeks={weeks} />
          ) : selectedDays.length ? (
            <div
              className="bar-chart daily-bars"
              role="img"
              aria-label="Importe de ventas registradas por día"
            >
              {selectedDays.map((d: Row) => (
                <div
                  className="bar-column"
                  key={d.date}
                  title={d.date + ': ' + money(d.sales) + ' · ' + d.count + ' ventas'}
                >
                  <strong>{money(d.sales)}</strong>
                  <div className="bar-track">
                    <span
                      style={{
                        height:
                          (Number(d.sales) > 0
                            ? Math.max(4, (Number(d.sales) / maxDaily) * 100)
                            : 0) + '%',
                      }}
                    />
                  </div>
                  <small>
                    {new Intl.DateTimeFormat('es-BO', { weekday: 'short', timeZone: 'UTC' }).format(
                      new Date(d.date + 'T12:00:00Z')
                    )}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Sin ventas registradas en este periodo.</Empty>
          )}
        </div>
        <div className="chart-panel">
          <div className="chart-heading">
            <div>
              <span className="eyebrow">INGRESOS CONFIRMADOS</span>
              <h2>Por método de pago</h2>
            </div>
            <CreditCard size={20} />
          </div>
          {payments.length ? (
            <div className="rank-list">
              {payments.map((p) => (
                <div className="rank-row" key={p.method}>
                  <div>
                    <strong>
                      {({ CASH: 'Efectivo', QR: 'QR', CARD: 'Tarjeta' } as Row)[p.method] ??
                        p.method}
                    </strong>
                    <span>{money(p.total)}</span>
                  </div>
                  <div className="rank-track">
                    <span style={{ width: (Number(p.total) / paymentMax) * 100 + '%' }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Sin pagos registrados todavía.</Empty>
          )}
        </div>
        <div className="chart-panel">
          <div className="chart-heading">
            <div>
              <span className="eyebrow">CANTIDAD VENDIDA</span>
              <h2>Más vendidos</h2>
            </div>
            <ShoppingBag size={20} />
          </div>
          {products.length ? (
            <div className="rank-list">
              {products.map((p) => (
                <div className="rank-row" key={p.name}>
                  <div>
                    <strong>{p.name}</strong>
                    <span>
                      {p.quantity} unidades · {money(p.sales)}
                    </span>
                  </div>
                  <div className="rank-track">
                    <span style={{ width: (Number(p.quantity) / productMax) * 100 + '%' }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty>El detalle aparecerá cuando se registren ventas.</Empty>
          )}
        </div>
      </section>
    </>
  );
}
function WeeklyTrend({ weeks }: { weeks: Row[] }) {
  if (!weeks.length) return <Empty>Sin ventas registradas en este periodo.</Empty>;
  const width = 920,
    height = 230,
    left = 82,
    right = 22,
    top = 16,
    bottom = 38,
    plotWidth = width - left - right,
    plotHeight = height - top - bottom;
  const max = Math.max(1, ...weeks.map((w) => Number(w.sales))),
    total = weeks.reduce((sum, w) => sum + Number(w.sales), 0),
    operations = weeks.reduce((sum, w) => sum + Number(w.count), 0),
    peak = weeks.reduce((best, w) => (Number(w.sales) > Number(best.sales) ? w : best), weeks[0]);
  const points = weeks.map((w, index) => ({
    x: left + (weeks.length === 1 ? plotWidth / 2 : (index * plotWidth) / (weeks.length - 1)),
    y: top + plotHeight - (Number(w.sales) / max) * plotHeight,
    week: w,
  }));
  const line = points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '),
    area = `${line} L ${points[points.length - 1].x} ${top + plotHeight} L ${points[0].x} ${top + plotHeight} Z`;
  const label = (value: number) =>
    value >= 1000
      ? `Bs ${(value / 1000).toLocaleString('es-BO', { maximumFractionDigits: 1 })} mil`
      : `Bs ${Math.round(value)}`;
  const weekLabel = (value: string) =>
    new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(
      new Date(value + 'T12:00:00Z')
    );
  return (
    <div className="weekly-trend-wrap">
      <div className="weekly-trend-summary">
        <div>
          <span>Total del periodo</span>
          <strong>{money(total)}</strong>
        </div>
        <div>
          <span>Semana más alta</span>
          <strong>{money(peak.sales)}</strong>
          <small>{weekLabel(peak.week_start)}</small>
        </div>
        <div>
          <span>Operaciones</span>
          <strong>{operations}</strong>
        </div>
      </div>
      <svg
        className="weekly-trend"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Tendencia semanal de ventas por ${money(total)} en ${weeks.length} semanas`}
      >
        <defs>
          <linearGradient id="weekly-sales-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#D39470" stopOpacity=".32" />
            <stop offset="100%" stopColor="#D39470" stopOpacity=".03" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((i) => {
          const y = top + (i * plotHeight) / 4,
            value = (max * (4 - i)) / 4;
          return (
            <g key={i}>
              <line x1={left} x2={width - right} y1={y} y2={y} stroke="#eee5dc" strokeWidth="1" />
              <text x={left - 12} y={y + 4} textAnchor="end" className="trend-axis-label">
                {label(value)}
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#weekly-sales-fill)" />
        <path
          d={line}
          fill="none"
          stroke="#7B3D24"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((p, i) => (
          <g key={p.week.week_start}>
            <circle
              cx={p.x}
              cy={p.y}
              r={Number(p.week.sales) > 0 ? 5 : 3.5}
              fill="#fffaf5"
              stroke="#7B3D24"
              strokeWidth="2"
            >
              <title>
                {weekLabel(p.week.week_start)}: {money(p.week.sales)} · {p.week.count} operaciones
              </title>
            </circle>
            {(i % 3 === 0 || i === points.length - 1) && (
              <text x={p.x} y={height - 13} textAnchor="middle" className="trend-date-label">
                {weekLabel(p.week.week_start)}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="trend-note">
        <span>
          <i />
          Ventas registradas por semana
        </span>
        <small>
          {weeks.length} semanas · {operations} operaciones confirmadas
        </small>
      </div>
    </div>
  );
}
function SalesTable({ rows }: { rows: Row[] }) {
  return (
    <Table
      rows={rows}
      columns={[
        { label: 'Venta', cell: (r) => <strong className="mono">#{short(r.sale_id)}</strong> },
        { label: 'Fecha', cell: (r) => date(r.created_at) },
        {
          label: 'Pago',
          cell: (r) =>
            (({ CASH: 'Efectivo', QR: 'QR', CARD: 'Tarjeta' }) as Row)[r.payment_method] ??
            r.payment_method,
        },
        { label: 'Estado', cell: (r) => <Badge status={r.status} /> },
        { label: 'Total', cell: (r) => <strong>{money(r.total)}</strong> },
      ]}
    />
  );
}
function Sales({ toast, openReceipt }: { toast: Toast; openReceipt: (id: string) => void }) {
  const { data, error, loading, reload } = useLoad('/sales');
  const [search, setSearch] = useState(''),
    [selected, setSelected] = useState<Row | null>(null);
  const sales: Row[] = (data?.sales ?? []).filter(
    (r: Row) =>
      !search ||
      [r.sale_id, r.payment_method, ...(r.items ?? []).map((i: Row) => i.product_name)]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  const columns = [
    { label: 'Venta', cell: (r: Row) => <strong className="mono">#{short(r.sale_id)}</strong> },
    { label: 'Fecha', cell: (r: Row) => date(r.created_at) },
    {
      label: 'Productos',
      cell: (r: Row) => (
        <span>
          {(r.items ?? []).reduce((n: number, i: Row) => n + Number(i.quantity), 0)} artículos ·{' '}
          {(r.items ?? []).length} tipos
        </span>
      ),
    },
    {
      label: 'Pago',
      cell: (r: Row) =>
        (({ CASH: 'Efectivo', QR: 'QR', CARD: 'Tarjeta' }) as Row)[r.payment_method] ??
        r.payment_method,
    },
    { label: 'Estado', cell: (r: Row) => <Badge status={r.status} /> },
    { label: 'Total', cell: (r: Row) => <strong>{money(r.total)}</strong> },
    {
      label: 'Detalle',
      cell: (r: Row) => (
        <button className="text-button" onClick={() => setSelected(r)}>
          Ver pedido <ChevronRight size={15} />
        </button>
      ),
    },
  ];
  return (
    <>
      <Title
        eyebrow="HISTORIAL"
        title="Ventas"
        subtitle="Busca una operación y revisa los productos, cantidades y forma de pago."
        actions={
          <button className="secondary" onClick={() => void reload()}>
            <RefreshCw size={16} />
            Actualizar
          </button>
        }
      />
      {error && <ErrorBox message={error} retry={reload} />}
      {(data?.pending ?? []).map((p: Row) => (
        <div className="pending-box" key={p.operation_id}>
          <LoaderCircle size={18} />
          <span>
            Operación #{short(p.operation_id)}: {p.last_error ?? 'En proceso'}
          </span>
          <button
            onClick={async () => {
              try {
                await send(`/sales/operations/${p.operation_id}/retry`, {});
                await reload();
                toast('Estado actualizado.');
              } catch (e) {
                toast((e as Error).message, true);
              }
            }}
          >
            Reintentar
          </button>
        </div>
      ))}
      <label className="search sales-search">
        <Search size={18} />
        <input
          aria-label="Buscar ventas"
          placeholder="Buscar por número, producto o pago…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="panel">
        {loading && !data ? (
          <Loading />
        ) : (
          <Table
            rows={sales}
            empty="No hay ventas que coincidan con la búsqueda."
            columns={columns}
          />
        )}
      </div>
      {selected && (
        <Modal title={`Venta #${short(selected.sale_id)}`} close={() => setSelected(null)}>
          <div className="sale-detail">
            <p className="muted">
              {date(selected.created_at)} ·{' '}
              {({ CASH: 'Efectivo', QR: 'QR', CARD: 'Tarjeta' } as Row)[selected.payment_method] ??
                selected.payment_method}
            </p>
            <div className="sale-lines">
              {(selected.items ?? []).map((item: Row, index: number) => (
                <div key={index}>
                  <div>
                    <strong>{item.product_name}</strong>
                    <small>
                      {item.quantity} × {money(item.unit_price)}
                    </small>
                  </div>
                  <strong>{money(item.subtotal)}</strong>
                </div>
              ))}
            </div>
            <div className="cart-total">
              <span>Total</span>
              <strong>{money(selected.total)}</strong>
            </div>
            {selected.receipt_id && (
              <div className="modal-footer">
                <button
                  className="primary"
                  onClick={() => {
                    openReceipt(selected.receipt_id);
                    setSelected(null);
                  }}
                >
                  <Printer size={17} />
                  Ver e imprimir comprobante
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

function MenuPage({ toast }: { toast: Toast }) {
  const stock = useLoad('/inventory/ingredients'),
    products = useLoad('/inventory/products');
  const [modal, setModal] = useState(false),
    [editing, setEditing] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState(''),
    [trackRecipe, setTrackRecipe] = useState(false),
    [recipe, setRecipe] = useState<Row[]>([]),
    [imageValue, setImageValue] = useState<string | null>(null),
    [imageName, setImageName] = useState(''),
    [imageBusy, setImageBusy] = useState(false);
  function open(row?: Row) {
    setEditing(row ?? null);
    setImageValue(row?.image_url ?? null);
    setImageName('');
    setFormError('');
    const rows =
      row?.recipe?.map((r: Row) => ({
        ingredient_id: r.ingredient_id,
        quantity: String(
          displayQty(
            r.quantity,
            stock.data?.find((i: Row) => i.ingredient_id === r.ingredient_id)?.unit_code ?? 'unit'
          )
        ),
      })) ?? [];
    setRecipe(
      rows.length ? rows : [{ ingredient_id: stock.data?.[0]?.ingredient_id ?? '', quantity: '1' }]
    );
    setTrackRecipe(!!rows.length);
    setFormError('');
    setModal(true);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setFormError('');
    try {
      await send(
        '/inventory/products' + (editing ? `/${editing.product_id}` : ''),
        {
          name: f.get('name'),
          price: f.get('price'),
          category_code: f.get('category'),
          image_url: imageValue,
          active: f.get('active') === 'on',
          available_for_sale: f.get('available_for_sale') === 'on',
          recipe: trackRecipe
            ? recipe.map((line: Row) => ({
                ...line,
                quantity: toBaseQty(
                  line.quantity,
                  stock.data?.find((i: Row) => i.ingredient_id === line.ingredient_id)?.unit_code ??
                    'unit'
                ),
              }))
            : [],
        },
        undefined,
        editing ? 'PATCH' : 'POST'
      );
      setModal(false);
      toast('Producto guardado en la carta.');
      await products.reload();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const activeProducts: Row[] = (products.data ?? []).filter((p: Row) => p.active),
    pausedProducts: Row[] = (products.data ?? []).filter((p: Row) => !p.active);
  const menuColumns = [
    {
      label: 'Producto',
      cell: (r: Row) => (
        <div className="menu-product-cell">
          <ProductPhoto
            src={r.image_url}
            alt={r.name}
            className="menu-product-photo"
            fallback={
              r.category_code === 'DRINK' ? <CupSoda size={20} /> : <UtensilsCrossed size={20} />
            }
          />
          <div>
            <strong>{r.name}</strong>
            <small className="table-subtitle">
              {({ FOOD: 'Comida', DRINK: 'Bebida', OTHER: 'Otro' } as Row)[r.category_code] ??
                'Comida'}
            </small>
          </div>
        </div>
      ),
    },
    { label: 'Precio', cell: (r: Row) => money(r.current_price) },
    {
      label: 'Control de stock',
      cell: (r: Row) => (
        <span className="badge blue">
          {r.availability_mode === 'RECIPE' ? 'Por receta' : 'Manual'}
        </span>
      ),
    },
    {
      label: 'Disponibilidad',
      cell: (r: Row) =>
        !r.available_for_sale ? (
          <span className="badge amber">Agotado manualmente</span>
        ) : r.availability_mode === 'RECIPE' ? (
          r.available > 0 ? (
            `${r.available} unidades según ingredientes`
          ) : (
            <span className="danger">Agotado por insumos</span>
          )
        ) : (
          'Disponible · control manual'
        ),
    },
    {
      label: 'Acción',
      cell: (r: Row) => (
        <div className="inline-actions">
          <button className="text-button" onClick={() => open(r)}>
            Editar
          </button>
          {r.availability_mode === 'MANUAL' && (
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await send(
                    `/inventory/products/${r.product_id}`,
                    {
                      name: r.name,
                      price: r.current_price,
                      category_code: r.category_code,
                      active: r.active,
                      available_for_sale: !r.available_for_sale,
                      image_url: r.image_url ?? null,
                      recipe: [],
                    },
                    undefined,
                    'PATCH'
                  );
                  toast(
                    r.available_for_sale
                      ? 'Producto marcado agotado.'
                      : 'Producto disponible en caja.'
                  );
                  await products.reload();
                } catch (e) {
                  toast((e as Error).message, true);
                }
              }}
            >
              {r.available_for_sale ? 'Marcar agotado' : 'Reponer disponible'}
            </button>
          )}
        </div>
      ),
    },
  ];
  const pausedColumns = [
    { label: 'Producto', cell: (r: Row) => <strong>{r.name}</strong> },
    { label: 'Precio', cell: (r: Row) => money(r.current_price) },
    {
      label: 'Acción',
      cell: (r: Row) => (
        <button className="text-button" onClick={() => open(r)}>
          Editar y reactivar
        </button>
      ),
    },
  ];
  return (
    <>
      <Title
        eyebrow="MENÚ QUE VE EL CAJERO"
        title="Carta"
        subtitle="Agrega todos los platos y bebidas que ofreces, define su precio y disponibilidad."
        actions={
          <button className="primary" onClick={() => open()}>
            <Plus size={18} />
            Agregar producto
          </button>
        }
      />
      {products.error && <ErrorBox message={products.error} retry={products.reload} />}
      <div className="inventory-help">
        <strong>Recetas opcionales</strong>
        <span>
          Sin receta, puedes vender el producto y marcarlo agotado cuando haga falta. Si agregas una
          receta estándar, el sistema estima insumos y descuenta esa cantidad por venta; no exige
          que cocina pese cada porción.
        </span>
      </div>
      <div className="panel">
        <div className="panel-title">
          <h2>Productos de la carta</h2>
          <span className="muted">{activeProducts.length} registrados</span>
        </div>
        {products.loading && !products.data ? (
          <Loading />
        ) : (
          <Table rows={activeProducts} columns={menuColumns} />
        )}
      </div>
      <div className="panel below">
        <div className="panel-title">
          <h2>Productos pausados</h2>
          <span className="muted">No aparecen en caja</span>
        </div>
        <Table rows={pausedProducts} empty="No hay productos pausados." columns={pausedColumns} />
      </div>
      {modal && (
        <Modal
          title={editing ? 'Editar producto' : 'Agregar a la carta'}
          close={() => !busy && setModal(false)}
        >
          <form onSubmit={submit}>
            <Field label="Nombre del plato o bebida">
              <input
                name="name"
                required
                defaultValue={editing?.name}
                maxLength={150}
                placeholder="Ej. Hamburguesa clásica"
                autoFocus
              />
            </Field>
            <div className="form-grid">
              <Field label="Categoría">
                <select name="category" defaultValue={editing?.category_code ?? 'FOOD'}>
                  <option value="FOOD">Comida</option>
                  <option value="DRINK">Bebida</option>
                  <option value="OTHER">Otro</option>
                </select>
              </Field>
              <Field label="Precio de venta (Bs)">
                <input
                  name="price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  defaultValue={editing?.current_price}
                />
              </Field>
            </div>
            <Field label="Foto del producto (opcional)">
              <div className="image-upload">
                <input
                  id="product-image"
                  className="image-upload-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={imageBusy}
                  onChange={async (e) => {
                    const input = e.currentTarget;
                    const file = input.files?.[0];
                    if (!file) return;
                    setFormError('');
                    if (file.size > 8 * 1024 * 1024) {
                      setFormError('La foto debe pesar menos de 8 MB.');
                      input.value = '';
                      return;
                    }
                    setImageBusy(true);
                    try {
                      const bitmap = await createImageBitmap(file);
                      const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
                      const canvas = document.createElement('canvas');
                      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
                      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
                      const context = canvas.getContext('2d');
                      if (!context) throw new Error('No se pudo preparar la imagen.');
                      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
                      bitmap.close();
                      const value = canvas.toDataURL('image/webp', 0.82);
                      if (!value.startsWith('data:image/webp;base64,') || value.length > 1400000)
                        throw new Error(
                          'No se pudo comprimir la foto al tamaño permitido. Prueba con otra imagen.'
                        );
                      setImageName(file.name);
                      setImageValue(value);
                    } catch (error) {
                      setFormError((error as Error).message || 'No se pudo leer la imagen.');
                    } finally {
                      setImageBusy(false);
                      input.value = '';
                    }
                  }}
                />
                <label htmlFor="product-image" className="image-upload-button">
                  Elegir foto
                </label>
                <span className="image-upload-name" aria-live="polite">
                  {imageBusy
                    ? 'Preparando foto…'
                    : imageName ||
                      (editing?.image_url ? 'Foto actual conservada' : 'Ninguna foto seleccionada')}
                </span>
              </div>
              <small className="field-hint">
                PNG, JPG o WebP. La foto se ajusta automáticamente para mostrarla en Carta y Punto
                de venta.
              </small>
            </Field>
            {imageValue && (
              <div className="image-preview">
                <ProductPhoto
                  src={imageValue}
                  alt={editing?.name ?? 'Vista previa del producto'}
                  className="menu-image-preview"
                  fallback={<UtensilsCrossed />}
                />
                <span>Vista previa de la foto</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setImageValue(null);
                    setImageName('');
                  }}
                >
                  Quitar foto
                </button>
              </div>
            )}
            <label className="checkbox">
              <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} />
              Producto listado en la carta
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                name="available_for_sale"
                defaultChecked={editing?.available_for_sale ?? true}
              />
              Disponible ahora en el punto de venta
            </label>
            <label className="recipe-toggle">
              <input
                type="checkbox"
                checked={trackRecipe}
                onChange={(e) => setTrackRecipe(e.target.checked)}
              />
              <span>
                <strong>Descontar insumos mediante receta estándar</strong>
                <small>Opcional: úsalo solo si quieres estimar el stock consumido por venta.</small>
              </span>
            </label>
            {trackRecipe && (
              <div className="recipe-editor">
                <p className="small-note">
                  La cantidad es una referencia de inventario por producto vendido, no una
                  instrucción para preparar cada plato pesando exactamente.
                </p>
                {recipe.map((line, index) => (
                  <div className="recipe-line" key={index}>
                    <select
                      aria-label={`Insumo ${index + 1}`}
                      required
                      value={line.ingredient_id}
                      onChange={(e) =>
                        setRecipe(
                          recipe.map((r, i) =>
                            i === index ? { ...r, ingredient_id: e.target.value } : r
                          )
                        )
                      }
                    >
                      {stock.data?.map((r: Row) => (
                        <option key={r.ingredient_id} value={r.ingredient_id}>
                          {r.name} ({unitName(r.unit_code)})
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={`Cantidad ${unitName(stock.data?.find((i: Row) => i.ingredient_id === line.ingredient_id)?.unit_code ?? 'unit')} por producto ${index + 1}`}
                      type="number"
                      min="0.001"
                      step="0.001"
                      required
                      value={line.quantity}
                      onChange={(e) =>
                        setRecipe(
                          recipe.map((r, i) =>
                            i === index ? { ...r, quantity: e.target.value } : r
                          )
                        )
                      }
                    />
                    <small className="recipe-unit">
                      {unitName(
                        stock.data?.find((i: Row) => i.ingredient_id === line.ingredient_id)
                          ?.unit_code ?? 'unit'
                      )}{' '}
                      / producto
                    </small>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Quitar insumo"
                      disabled={recipe.length === 1}
                      onClick={() => setRecipe(recipe.filter((_, i) => i !== index))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setRecipe([
                      ...recipe,
                      { ingredient_id: stock.data?.[0]?.ingredient_id ?? '', quantity: '1' },
                    ])
                  }
                >
                  <Plus size={16} />
                  Agregar insumo
                </button>
              </div>
            )}
            {formError && <ErrorBox message={formError} />}
            <div className="modal-footer">
              <Submit
                busy={busy || imageBusy}
                label={editing ? 'Guardar cambios' : 'Agregar producto'}
              />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Inventory({ toast }: { toast: Toast }) {
  const stock = useLoad('/inventory/ingredients'),
    movements = useLoad('/inventory/movements'),
    summary = useLoad('/inventory/summary');
  const [tab, setTab] = useState('Existencias'),
    [modal, setModal] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState(''),
    [search, setSearch] = useState(''),
    [category, setCategory] = useState('ALL'),
    [countIngredient, setCountIngredient] = useState(''),
    [countQty, setCountQty] = useState(''),
    [newUnit, setNewUnit] = useState('g');
  const key = useRef(crypto.randomUUID());
  const items: Row[] = stock.data ?? [];
  const chosen = items.find((i) => i.ingredient_id === countIngredient);
  useEffect(() => {
    if (!countIngredient && items.length) setCountIngredient(items[0].ingredient_id);
  }, [countIngredient, items]);
  function open(type: string, row?: Row) {
    setModal(type);
    setFormError('');
    key.current = crypto.randomUUID();
    if (type === 'count' && row) {
      setCountIngredient(row.ingredient_id);
      setCountQty(displayQty(row.available, row.unit_code));
    } else if (type === 'count' && items.length) {
      const first = items[0];
      setCountIngredient(first.ingredient_id);
      setCountQty(displayQty(first.available, first.unit_code));
    }
  }
  const filtered = items.filter(
    (i) =>
      (category === 'ALL' || i.category_code === category) &&
      i.name.toLowerCase().includes(search.toLowerCase())
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setFormError('');
    try {
      if (modal === 'ingredient')
        await send('/inventory/ingredients', {
          name: f.get('name'),
          unit_code: f.get('unit'),
          category_code: f.get('category'),
          minimum_stock: f.get('minimum_stock') || '0',
          initial_stock: f.get('initial_stock') || '0',
        });
      if (modal === 'count')
        await send(
          '/inventory/counts',
          {
            ingredient_id: countIngredient,
            counted_quantity: countQty,
            note: String(f.get('note')),
          },
          key.current
        );
      setModal(null);
      toast(modal === 'count' ? 'Conteo físico registrado.' : 'Insumo agregado al inventario.');
      await Promise.all([stock.reload(), movements.reload(), summary.reload()]);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const labels: Row = {
    PROTEIN: 'Proteínas',
    PRODUCE: 'Acompañamientos',
    BEVERAGE: 'Bebidas',
    PACKAGING: 'Empaques',
    CLEANING: 'Limpieza',
    OTHER: 'Otros',
  };
  const realWeeks: Row[] =
    summary.data?.weekly_movements?.filter((w: Row) => w.ingredient_id === countIngredient) ?? [];
  const chartWeeks: Row[] = realWeeks;
  const chartMax = Math.max(
    1,
    ...chartWeeks.flatMap((w) => [Number(w.received), Number(w.consumed), Number(w.adjusted)])
  );
  return (
    <>
      <Title
        eyebrow="CONTROL DE LA SUCURSAL"
        title="Inventario"
        subtitle="Revisa existencias, registra conteos físicos y detecta qué insumos necesitan reposición."
        actions={
          <>
            <button className="secondary" onClick={() => open('count')} disabled={!items.length}>
              <CheckCircle2 size={16} />
              Hacer conteo
            </button>
            <button className="primary" onClick={() => open('ingredient')}>
              <Plus size={18} />
              Nuevo insumo
            </button>
          </>
        }
      />
      {stock.error && <ErrorBox message={stock.error} retry={stock.reload} />}
      <div className="inventory-help">
        <strong>Cuenta lo que tienes en cocina y almacén.</strong>
        <span>
          Las cantidades se muestran en kg, litros o unidades. El conteo físico corrige el saldo
          automáticamente; registra reposiciones desde Compras y recetas desde Carta si deseas
          estimar consumo por venta.
        </span>
      </div>
      <div className="inventory-stats">
        <div>
          <span>Insumos activos</span>
          <strong>{summary.data?.item_count ?? items.length}</strong>
        </div>
        <div className="inventory-stat-warn">
          <span>Necesitan reposición</span>
          <strong>{summary.data?.low_stock ?? items.filter((i) => i.low_stock).length}</strong>
        </div>
        <div className="inventory-stat-empty">
          <span>Sin existencia</span>
          <strong>
            {summary.data?.out_of_stock ?? items.filter((i) => Number(i.available) <= 0).length}
          </strong>
        </div>
      </div>
      <div className="tabs standalone inventory-tabs">
        {['Existencias', 'Movimientos', 'Tendencia 90 días'].map((t) => (
          <button className={tab === t ? 'active' : ''} key={t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Existencias' && (
        <>
          <div className="inventory-toolbar">
            <label className="search">
              <Search size={17} />
              <input
                aria-label="Buscar insumo"
                placeholder="Buscar insumo…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Filtrar categoría"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="ALL">Todas las categorías</option>
              {Object.entries(labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v as string}
                </option>
              ))}
            </select>
          </div>
          <div className="panel">
            <div className="panel-title">
              <h2>Existencias de la sucursal</h2>
              <span className="muted">{filtered.length} insumos</span>
            </div>
            {stock.loading && !stock.data ? (
              <Loading />
            ) : (
              <Table
                rows={filtered}
                empty="No hay insumos que coincidan. Prueba otra búsqueda o agrega uno nuevo."
                columns={[
                  {
                    label: 'Insumo',
                    cell: (r: Row) => (
                      <div>
                        <strong>{r.name}</strong>
                        <small className="table-subtitle">
                          {labels[r.category_code] ?? labels.OTHER}
                        </small>
                      </div>
                    ),
                  },
                  {
                    label: 'Existencia',
                    cell: (r: Row) => (
                      <strong className="inventory-quantity">
                        {displayQty(r.available, r.unit_code)}{' '}
                        <small>{unitName(r.unit_code)}</small>
                      </strong>
                    ),
                  },
                  {
                    label: 'Aviso de reposición',
                    cell: (r: Row) => (
                      <span>
                        {displayQty(r.minimum_stock, r.unit_code)} {unitName(r.unit_code)}
                      </span>
                    ),
                  },
                  {
                    label: 'Estado',
                    cell: (r: Row) =>
                      Number(r.available) <= 0 ? (
                        <span className="badge red">Agotado</span>
                      ) : r.low_stock ? (
                        <span className="badge amber">Reponer pronto</span>
                      ) : (
                        <span className="badge green">Disponible</span>
                      ),
                  },
                  {
                    label: 'Acción',
                    cell: (r: Row) => (
                      <button className="text-button" onClick={() => open('count', r)}>
                        Contar
                      </button>
                    ),
                  },
                ]}
              />
            )}
          </div>
        </>
      )}
      {tab === 'Movimientos' && (
        <div className="panel">
          <div className="panel-title">
            <h2>Actividad reciente</h2>
            <button className="secondary" onClick={() => void movements.reload()}>
              <RefreshCw size={15} />
              Actualizar
            </button>
          </div>
          {movements.error ? (
            <ErrorBox message={movements.error} retry={movements.reload} />
          ) : (
            <Table
              rows={movements.data ?? []}
              empty="Aún no hay movimientos. Registra una compra o un conteo físico."
              columns={[
                { label: 'Fecha y hora', cell: (r: Row) => date(r.occurred_at) },
                { label: 'Insumo', cell: (r: Row) => <strong>{r.name}</strong> },
                {
                  label: 'Movimiento',
                  cell: (r: Row) =>
                    (
                      ({
                        OPENING: 'Existencia inicial',
                        RECEIPT: 'Compra recibida',
                        ADJUSTMENT: 'Conteo o merma',
                        CONSUMPTION: 'Consumo estimado por receta',
                      }) as Row
                    )[r.reason],
                },
                {
                  label: 'Variación',
                  cell: (r: Row) => (
                    <strong className={Number(r.quantity) < 0 ? 'danger' : 'positive'}>
                      {Number(r.quantity) > 0 ? '+' : '−'}
                      {displayQty(Math.abs(Number(r.quantity)), r.unit_code)}{' '}
                      {unitName(r.unit_code)}
                    </strong>
                  ),
                },
                { label: 'Nota', cell: (r: Row) => r.note || '—' },
              ]}
            />
          )}
        </div>
      )}
      {tab === 'Tendencia 90 días' && (
        <div className="chart-panel inventory-trend">
          <div className="chart-heading">
            <div>
              <span className="eyebrow">MOVIMIENTOS POR SEMANA</span>
              <h2>Actividad de inventario · últimos 3 meses</h2>
            </div>
            <BarChart3 size={20} />
          </div>
          <div className="inventory-trend-controls">
            <label className="field-label">
              Insumo para analizar
              <select value={countIngredient} onChange={(e) => setCountIngredient(e.target.value)}>
                {items.map((i) => (
                  <option key={i.ingredient_id} value={i.ingredient_id}>
                    {i.name} · {unitName(i.unit_code)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {chartWeeks.length ? (
            <>
              <div className="inventory-chart">
                {chartWeeks.map((w: Row, i: number) => (
                  <div
                    className="inventory-week"
                    key={String(w.week_start) + i}
                    title={`Entradas ${displayQty(w.received, chosen?.unit_code ?? 'unit')} · Consumo ${displayQty(w.consumed, chosen?.unit_code ?? 'unit')} · Ajustes ${displayQty(w.adjusted, chosen?.unit_code ?? 'unit')}`}
                  >
                    <div className="inventory-week-bars">
                      <span
                        className="received-bar"
                        style={{ height: `${Math.max(3, (Number(w.received) / chartMax) * 100)}%` }}
                      />
                      <span
                        className="consumed-bar"
                        style={{ height: `${Math.max(3, (Number(w.consumed) / chartMax) * 100)}%` }}
                      />
                    </div>
                    <strong>{displayQty(w.consumed, chosen?.unit_code ?? 'unit')}</strong>
                    <small>
                      {new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short' }).format(
                        new Date(w.week_start)
                      )}
                    </small>
                  </div>
                ))}
              </div>
              <div className="chart-legend">
                <span>
                  <i className="legend-received" />
                  Recibido
                </span>
                <span>
                  <i className="legend-consumed" />
                  Consumo/merma
                </span>
              </div>
            </>
          ) : (
            <div className="empty">
              <Package size={26} />
              <p>No hay movimientos reales registrados para este insumo en el periodo.</p>
            </div>
          )}
        </div>
      )}
      {modal && (
        <Modal
          title={modal === 'ingredient' ? 'Agregar insumo' : 'Conteo físico de existencias'}
          close={() => !busy && setModal(null)}
        >
          <form onSubmit={submit}>
            {modal === 'ingredient' ? (
              <>
                <Field label="Nombre del insumo">
                  <input
                    name="name"
                    required
                    maxLength={150}
                    placeholder="Ej. papa, pollo, aceite, cajas para llevar"
                    autoFocus
                  />
                </Field>
                <div className="form-grid">
                  <Field label="Categoría">
                    <select name="category" defaultValue="OTHER">
                      <option value="PROTEIN">Proteína</option>
                      <option value="PRODUCE">Acompañamiento y vegetales</option>
                      <option value="BEVERAGE">Bebidas</option>
                      <option value="PACKAGING">Empaques</option>
                      <option value="CLEANING">Limpieza</option>
                      <option value="OTHER">Otro</option>
                    </select>
                  </Field>
                  <Field label="Unidad para contar">
                    <select
                      name="unit"
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                    >
                      <option value="g">Kilogramos (kg)</option>
                      <option value="ml">Litros (L)</option>
                      <option value="unit">Unidades</option>
                    </select>
                  </Field>
                </div>
                <p className="field-hint inventory-unit-help">
                  Cuenta en la forma práctica del día a día: kg para alimentos por peso, L para
                  líquidos y unidades para piezas o envases. Por ejemplo, registra 2.5 kg; no tienes
                  que escribir 2500 gramos.
                </p>
                <div className="form-grid">
                  <Field label={`Avisar cuando queden (${unitName(newUnit)})`}>
                    <input
                      name="minimum_stock"
                      type="number"
                      min="0"
                      step="0.001"
                      defaultValue="0"
                    />
                  </Field>
                  <Field label={`Existencia inicial (${unitName(newUnit)}) · opcional`}>
                    <input
                      name="initial_stock"
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder="0"
                    />
                  </Field>
                </div>
              </>
            ) : (
              <>
                <Field label="Insumo">
                  <select
                    value={countIngredient}
                    onChange={(e) => {
                      setCountIngredient(e.target.value);
                      const i = items.find((x) => x.ingredient_id === e.target.value);
                      setCountQty(i ? displayQty(i.available, i.unit_code) : '0');
                    }}
                    required
                  >
                    {items.map((i) => (
                      <option value={i.ingredient_id} key={i.ingredient_id}>
                        {i.name} · {unitName(i.unit_code)}
                      </option>
                    ))}
                  </select>
                </Field>
                {chosen && (
                  <p className="count-current">
                    El sistema espera{' '}
                    <strong>
                      {displayQty(chosen.available, chosen.unit_code)} {unitName(chosen.unit_code)}
                    </strong>
                    . Escribe lo que contaste físicamente; el sistema calcula la diferencia.
                  </p>
                )}
                <Field label={`Cantidad contada (${unitName(chosen?.unit_code ?? 'unit')})`}>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    required
                    value={countQty}
                    onChange={(e) => setCountQty(e.target.value)}
                    autoFocus
                  />
                </Field>
                <Field label="Motivo del conteo">
                  <select name="note">
                    <option value="Conteo físico de turno">Conteo físico de turno</option>
                    <option value="Conteo por merma o desperdicio">Merma o desperdicio</option>
                    <option value="Conteo por vencimiento">Producto vencido</option>
                    <option value="Conteo de apertura">Apertura de sucursal</option>
                  </select>
                </Field>
              </>
            )}
            {formError && <ErrorBox message={formError} />}
            <div className="modal-footer">
              <Submit
                busy={busy}
                label={modal === 'ingredient' ? 'Guardar insumo' : 'Registrar conteo'}
              />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
function Purchases({ toast }: { toast: Toast }) {
  const purchases = useLoad('/purchasing/purchases'),
    suppliers = useLoad('/purchasing/suppliers'),
    stock = useLoad('/inventory/ingredients');
  const [modal, setModal] = useState<string | null>(null),
    [lines, setLines] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  function open(type: string) {
    setModal(type);
    setError('');
    key.current = crypto.randomUUID();
    setLines([
      { ingredient_id: stock.data?.[0]?.ingredient_id ?? '', quantity: '1', unit_price: '0' },
    ]);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (modal === 'supplier') {
        await send('/purchasing/suppliers', {
          code: f.get('code'),
          name: f.get('name'),
          tax_id: f.get('tax_id') || null,
        });
        await suppliers.reload();
        toast('Proveedor creado.');
      } else {
        const r = await send(
          '/purchasing/purchases',
          {
            supplier_id: f.get('supplier'),
            document: f.get('document'),
            lines: lines.map((line: Row) => {
              const u =
                stock.data?.find((item: Row) => item.ingredient_id === line.ingredient_id)
                  ?.unit_code ?? 'unit';
              const factor = u === 'g' || u === 'ml' ? 1000 : 1;
              return {
                ...line,
                quantity: toBaseQty(line.quantity, u),
                unit_price: Number(line.unit_price) / factor,
              };
            }),
          },
          key.current
        );
        toast(
          r.status === 'COMPLETED'
            ? 'Reposición registrada e inventario actualizado.'
            : 'Reposición en proceso. Se completará automáticamente.'
        );
        await purchases.reload();
      }
      setModal(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Title
        eyebrow="ABASTECIMIENTO DE INSUMOS"
        title="Reposiciones"
        subtitle="Registra las entregas que aumentan el stock de cocina; vender no depende de anotar cada compra."
        actions={
          <>
            <button className="secondary" onClick={() => open('supplier')}>
              <Plus size={16} />
              Proveedor
            </button>
            <button className="primary" onClick={() => open('purchase')}>
              <Plus size={18} />
              Registrar reposición
            </button>
          </>
        }
      />
      <div className="inventory-help">
        <strong>¿Por qué registrar una reposición?</strong>
        <span>
          El sistema suma los insumos recibidos y guarda proveedor, costo y documento. Para un
          conteo físico o una merma usa “Registrar conteo o merma” en Inventario.
        </span>
      </div>
      {purchases.error && <ErrorBox message={purchases.error} retry={purchases.reload} />}{' '}
      {purchases.data?.pending?.map((p: Row) => (
        <div className="pending-box" key={p.operation_id}>
          <LoaderCircle size={17} />
          {p.last_error ?? 'Reposición en proceso'}
          <button onClick={() => void purchases.reload()}>Actualizar</button>
        </div>
      ))}
      <div className="panel">
        <div className="panel-title">
          <h2>Reposiciones recibidas</h2>
          <span className="muted">{purchases.data?.purchases?.length ?? 0}</span>
        </div>
        <Table
          rows={purchases.data?.purchases ?? []}
          columns={[
            { label: 'Documento', cell: (r) => <strong>{r.supplier_document}</strong> },
            { label: 'Proveedor', cell: (r) => r.supplier_name },
            { label: 'Fecha', cell: (r) => date(r.created_at) },
            { label: 'Importe registrado', cell: (r) => <strong>{money(r.total)}</strong> },
          ]}
        />
      </div>
      <div className="panel below">
        <div className="panel-title">
          <h2>Proveedores frecuentes</h2>
          <span className="muted">{suppliers.data?.length ?? 0} registrados</span>
        </div>
        <Table
          rows={suppliers.data ?? []}
          columns={[
            { label: 'Código', cell: (r) => r.code },
            { label: 'Nombre', cell: (r) => r.name },
            { label: 'Identificación tributaria', cell: (r) => r.tax_id ?? '—' },
          ]}
        />
      </div>
      {modal && (
        <Modal
          title={modal === 'supplier' ? 'Agregar proveedor' : 'Registrar reposición recibida'}
          close={() => !busy && setModal(null)}
        >
          <form onSubmit={submit}>
            {modal === 'supplier' ? (
              <>
                <Field label="Código">
                  <input name="code" required maxLength={40} />
                </Field>
                <Field label="Nombre">
                  <input name="name" required maxLength={150} />
                </Field>
                <Field label="Identificación tributaria (opcional)">
                  <input name="tax_id" maxLength={30} />
                </Field>
              </>
            ) : (
              <>
                <Field label="Proveedor">
                  <select name="supplier" required>
                    {suppliers.data?.map((s: Row) => (
                      <option key={s.supplier_id} value={s.supplier_id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="N.º de documento del proveedor">
                  <input name="document" required maxLength={100} />
                </Field>
                <div className="purchase-labels">
                  <span>Insumo</span>
                  <span>Cantidad</span>
                  <span>Bs / unidad</span>
                </div>
                {lines.map((l, index) => (
                  <div className="purchase-line" key={index}>
                    <select
                      aria-label={`Insumo recibido ${index + 1}`}
                      required
                      value={l.ingredient_id}
                      onChange={(e) =>
                        setLines(
                          lines.map((r, i) =>
                            i === index ? { ...r, ingredient_id: e.target.value } : r
                          )
                        )
                      }
                    >
                      {stock.data?.map((s: Row) => (
                        <option key={s.ingredient_id} value={s.ingredient_id}>
                          {s.name} · {unitName(s.unit_code)}
                        </option>
                      ))}
                    </select>
                    {['quantity', 'unit_price'].map((k) => (
                      <input
                        aria-label={`${k === 'quantity' ? 'Cantidad en ' + unitName(stock.data?.find((x: Row) => x.ingredient_id === l.ingredient_id)?.unit_code ?? 'unit') : 'Costo por ' + unitName(stock.data?.find((x: Row) => x.ingredient_id === l.ingredient_id)?.unit_code ?? 'unit')} de línea ${index + 1}`}
                        key={k}
                        type="number"
                        required
                        step="0.000001"
                        min={k === 'quantity' ? '0.000001' : '0'}
                        value={l[k]}
                        onChange={(e) =>
                          setLines(
                            lines.map((r, i) => (i === index ? { ...r, [k]: e.target.value } : r))
                          )
                        }
                      />
                    ))}
                    <button
                      type="button"
                      aria-label="Quitar línea"
                      className="icon-button"
                      disabled={lines.length === 1}
                      onClick={() => setLines(lines.filter((_, i) => i !== index))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                <button
                  className="text-button"
                  type="button"
                  onClick={() =>
                    setLines([
                      ...lines,
                      {
                        ingredient_id: stock.data?.[0]?.ingredient_id ?? '',
                        quantity: '1',
                        unit_price: '0',
                      },
                    ])
                  }
                >
                  <Plus size={16} />
                  Agregar insumo recibido
                </button>
                <p className="small-note">
                  Ingresa cantidades y costos en la unidad mostrada junto a cada insumo (kg, L o
                  unidad). El sistema convierte internamente para mantener las recetas y existencias
                  consistentes.
                </p>
              </>
            )}
            {error && <ErrorBox message={error} />}
            <div className="modal-footer">
              <Submit
                busy={busy}
                label={modal === 'supplier' ? 'Guardar proveedor' : 'Sumar al inventario'}
              />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Expenses({ toast }: { toast: Toast }) {
  const expenses = useLoad('/expenses'),
    categories = useLoad('/expenses/categories');
  const [modal, setModal] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await send(
        '/expenses',
        {
          category_id: f.get('category'),
          description: f.get('description'),
          amount: f.get('amount'),
          occurred_at: new Date(String(f.get('date')) + 'T12:00:00-04:00').toISOString(),
        },
        key.current
      );
      setModal(false);
      toast('Gasto registrado.');
      await expenses.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Title
        eyebrow="CONTROL DE EGRESOS"
        title="Gastos operativos"
        subtitle="Alquiler, servicios y otros gastos. Las compras se registran por separado."
        actions={
          <button
            className="primary"
            onClick={() => {
              setModal(true);
              setError('');
              key.current = crypto.randomUUID();
            }}
          >
            <Plus size={18} />
            Registrar gasto
          </button>
        }
      />
      {expenses.error && <ErrorBox message={expenses.error} retry={expenses.reload} />}
      <div className="panel">
        <Table
          rows={expenses.data ?? []}
          columns={[
            { label: 'Descripción', cell: (r) => <strong>{r.description}</strong> },
            { label: 'Categoría', cell: (r) => r.category_name },
            { label: 'Fecha', cell: (r) => date(r.occurred_at) },
            { label: 'Importe', cell: (r) => <strong>{money(r.amount)}</strong> },
          ]}
        />
      </div>
      {modal && (
        <Modal title="Registrar gasto" close={() => !busy && setModal(false)}>
          <form onSubmit={submit}>
            <Field label="Categoría">
              <select name="category" required>
                {categories.data?.map((c: Row) => (
                  <option key={c.category_id} value={c.category_id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Descripción">
              <input name="description" minLength={3} maxLength={300} required />
            </Field>
            <div className="form-grid">
              <Field label="Importe (Bs)">
                <input name="amount" type="number" min="0.01" step="0.01" required />
              </Field>
              <Field label="Fecha">
                <input
                  name="date"
                  type="date"
                  defaultValue={new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'America/La_Paz',
                  }).format(new Date())}
                  required
                />
              </Field>
            </div>
            {error && <ErrorBox message={error} />}
            <div className="modal-footer">
              <Submit busy={busy} />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Receipts({ open }: { open: (id: string) => void }) {
  const { data, error, reload } = useLoad('/billing/receipts');
  return (
    <>
      <Title
        eyebrow="DOCUMENTOS"
        title="Comprobantes"
        subtitle="Registro interno de las ventas. No válido como factura fiscal."
        actions={
          <button className="secondary" onClick={() => void reload()}>
            <RefreshCw size={16} />
            Actualizar
          </button>
        }
      />
      {error && <ErrorBox message={error} retry={reload} />}
      <div className="panel">
        <Table
          rows={data ?? []}
          columns={[
            {
              label: 'Número',
              cell: (r) => (
                <strong className="mono">#{String(r.receipt_number).padStart(6, '0')}</strong>
              ),
            },
            { label: 'Fecha', cell: (r) => date(r.issued_at) },
            { label: 'Venta', cell: (r) => short(r.sale_ref) },
            { label: 'Total', cell: (r) => <strong>{money(r.total)}</strong> },
            {
              label: 'Documento',
              cell: (r) => (
                <button className="text-button" onClick={() => open(r.receipt_id)}>
                  <Printer size={16} />
                  Ver e imprimir
                </button>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}
function Receipt({ id, close }: { id: string; close: () => void }) {
  const { data, error } = useLoad(`/billing/receipts/${id}`);
  return (
    <Modal title="Comprobante de venta" close={close}>
      {error ? (
        <ErrorBox message={error} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="receipt-print">
            <h2>USnack.</h2>
            <p>COMPROBANTE INTERNO</p>
            <strong>N.º {String(data.receipt_number).padStart(6, '0')}</strong>
            <small>{date(data.issued_at)}</small>
            <table>
              <thead>
                <tr>
                  <th>Detalle</th>
                  <th>Cant.</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.lines.map((l: Row) => (
                  <tr key={l.line_no}>
                    <td>
                      {l.description_at_issue}
                      <small>{money(l.unit_price)} c/u</small>
                    </td>
                    <td>{l.quantity}</td>
                    <td>{money(l.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="cart-total">
              <span>Total</span>
              <strong>{money(data.total)}</strong>
            </div>
            <p>¡Gracias por tu compra!</p>
            <small>No válido como factura fiscal.</small>
          </div>
          <div className="modal-footer">
            <button className="primary" onClick={() => window.print()}>
              <Printer size={17} />
              Imprimir comprobante
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Reports({ toast }: { toast: Toast }) {
  const { data, error, loading, reload } = useLoad('/reports/summary');
  const weeks: Row[] = data?.weekly_sales ?? [];
  const periodTotal = weeks.reduce((sum, w) => sum + Number(w.sales), 0),
    operationCount = weeks.reduce((sum, w) => sum + Number(w.count), 0);
  const peak = weeks.reduce(
    (best, w) => (Number(w.sales) > Number(best?.sales ?? -1) ? w : best),
    null as Row | null
  );
  const weekDate = (value: string) =>
    new Intl.DateTimeFormat('es-BO', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(value + 'T12:00:00Z'));
  const weekRange = (value: string) => {
    const start = new Date(value + 'T12:00:00Z'),
      end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    const day = (d: Date) =>
        new Intl.DateTimeFormat('es-BO', { day: 'numeric', timeZone: 'UTC' }).format(d),
      month = (d: Date) =>
        new Intl.DateTimeFormat('es-BO', { month: 'short', timeZone: 'UTC' }).format(d),
      year = (d: Date) =>
        new Intl.DateTimeFormat('es-BO', { year: 'numeric', timeZone: 'UTC' }).format(d);
    return month(start) === month(end)
      ? `${day(start)}–${day(end)} ${month(end)} ${year(end)}`
      : `${day(start)} ${month(start)}–${day(end)} ${month(end)} ${year(end)}`;
  };
  return (
    <>
      <Title
        eyebrow="DETALLE Y EXPORTACIÓN"
        title="Reportes"
        subtitle="Consulta cifras semanales confirmadas y descarga los registros para analizarlos."
        actions={
          <button className="secondary" onClick={() => void reload()}>
            <RefreshCw size={16} />
            Actualizar
          </button>
        }
      />
      {error ? (
        <ErrorBox message={error} retry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="report-period-summary">
              <div>
                <span>Ventas confirmadas · 13 semanas</span>
                <strong>{money(periodTotal)}</strong>
              </div>
              <div>
                <span>Operaciones registradas</span>
                <strong>{operationCount}</strong>
              </div>
              <div>
                <span>Semana con más ventas</span>
                <strong>{peak ? money(peak.sales) : money(0)}</strong>
                <small>{peak ? weekDate(peak.week_start) : 'Sin actividad'}</small>
              </div>
            </div>
            <div className="inventory-help">
              <strong>Periodo: últimas 13 semanas.</strong>
              <span>
                Solo se incluyen ventas confirmadas guardadas en el sistema. Las semanas sin
                operaciones muestran Bs 0,00; no se generan ventas para completar el periodo.
              </span>
            </div>
            <div className="panel">
              <div className="panel-title">
                <div>
                  <h2>Detalle de ventas por semana</h2>
                  <span className="muted">
                    Cada fila cubre de lunes a domingo · importes en BOB
                  </span>
                </div>
              </div>
              <Table
                rows={weeks}
                empty="No hay ventas registradas en las últimas 13 semanas."
                columns={[
                  { label: 'Semana', cell: (r) => <strong>{weekRange(r.week_start)}</strong> },
                  {
                    label: 'Actividad',
                    cell: (r) => (
                      <span
                        className={
                          'week-activity ' + (Number(r.count) > 0 ? 'has-sales' : 'no-sales')
                        }
                      >
                        <i />
                        {Number(r.count) > 0 ? `${r.count} operaciones` : 'Sin ventas'}
                      </span>
                    ),
                  },
                  {
                    label: 'Total vendido',
                    cell: (r) => (
                      <strong className={Number(r.sales) > 0 ? '' : 'zero-sales'}>
                        {money(r.sales)}
                      </strong>
                    ),
                  },
                ]}
              />
            </div>
            <p className="small-note">
              Las exportaciones CSV contienen registros persistidos. Compras y gastos son egresos
              operativos; no representan utilidad contable.
            </p>
          </>
        )
      )}
      {data && (
        <div className="panel below">
          <div className="panel-title">
            <div>
              <h2>Descargar información</h2>
              <span className="muted">CSV · compatible con hojas de cálculo</span>
            </div>
          </div>
          {[
            {
              id: 'sales',
              name: 'Ventas',
              desc: 'Fechas, productos, importes, estados y métodos de pago.',
            },
            {
              id: 'purchases',
              name: 'Compras',
              desc: 'Documentos, proveedores e importes registrados.',
            },
            { id: 'expenses', name: 'Gastos', desc: 'Categorías, conceptos e importes.' },
          ].map((d) => (
            <div className="export-row" key={d.id}>
              <div>
                <strong>{d.name}</strong>
                <p>{d.desc}</p>
              </div>
              <button
                className="secondary"
                onClick={async () => {
                  try {
                    await download(d.id);
                    toast('Archivo descargado.');
                  } catch (e) {
                    toast((e as Error).message, true);
                  }
                }}
              >
                <Download size={17} />
                Descargar CSV
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function UsersPage({ toast }: { toast: Toast }) {
  const { data, error, reload } = useLoad('/auth/users');
  const [modal, setModal] = useState(false),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setFormError('');
    try {
      await send('/auth/users', Object.fromEntries(f));
      setModal(false);
      toast('Usuario creado.');
      await reload();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Title
        eyebrow="TU EQUIPO"
        title="Usuarios"
        subtitle="Accesos según la responsabilidad de cada persona."
        actions={
          <button
            className="primary"
            onClick={() => {
              setFormError('');
              setModal(true);
            }}
          >
            <Plus size={18} />
            Nuevo usuario
          </button>
        }
      />
      {error && <ErrorBox message={error} retry={reload} />}
      <div className="panel">
        <Table
          rows={data ?? []}
          columns={[
            { label: 'Nombre', cell: (r) => <strong>{r.display_name}</strong> },
            { label: 'Usuario', cell: (r) => r.username },
            {
              label: 'Rol',
              cell: (r) =>
                (
                  ({
                    ADMIN: 'Administrador',
                    CASHIER: 'Cajero',
                    STOCK: 'Inventario y compras',
                  }) as Row
                )[r.role],
            },
            {
              label: 'Estado',
              cell: (r) => <span className="badge green">{r.active ? 'Activo' : 'Inactivo'}</span>,
            },
          ]}
        />
      </div>
      {modal && (
        <Modal title="Nuevo usuario" close={() => !busy && setModal(false)}>
          <form onSubmit={submit}>
            <Field label="Nombre completo">
              <input name="display_name" required maxLength={150} />
            </Field>
            <Field label="Usuario">
              <input
                name="username"
                required
                minLength={3}
                maxLength={50}
                pattern="[A-Za-z0-9_.\-]+"
                autoComplete="off"
              />
            </Field>
            <Field label="Contraseña (mínimo 12 caracteres)">
              <input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </Field>
            <Field label="Rol">
              <select name="role">
                <option value="CASHIER">Cajero</option>
                <option value="STOCK">Inventario y compras</option>
                <option value="ADMIN">Administrador</option>
              </select>
            </Field>
            {formError && <ErrorBox message={formError} />}
            <div className="modal-footer">
              <Submit busy={busy} />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export default function App() {
  const [user, setUser] = useState<Row | null>(null),
    [checking, setChecking] = useState(true),
    [page, setPage] = useState<Page>((location.hash.slice(1) || 'pos') as Page),
    [mobile, setMobile] = useState(false),
    [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null),
    [receipt, setReceipt] = useState<string | null>(null);
  const toast = useCallback<Toast>((message, error = false) => setNotice({ message, error }), []);
  function logout() {
    sessionStorage.removeItem('usnack-token');
    setUser(null);
    setReceipt(null);
  }
  useEffect(() => {
    if (!sessionStorage.getItem('usnack-token')) {
      setChecking(false);
      return;
    }
    api('/auth/me')
      .then(setUser)
      .catch(logout)
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    const expired = () => {
      logout();
      toast('Tu sesión venció. Ingresa nuevamente.', true);
    };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [toast]);
  useEffect(() => {
    const handler = () => setPage((location.hash.slice(1) || 'pos') as Page);
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6500);
    return () => clearTimeout(t);
  }, [notice]);
  const allowed = pages.filter((p) => user && p.roles.includes(user.role));
  function navigate(p: Page) {
    setPage(p);
    location.hash = p;
    setMobile(false);
  }
  useEffect(() => {
    if (user && !allowed.some((p) => p.id === page)) navigate(allowed[0]?.id ?? 'pos');
  }, [user, page]);
  if (checking) return <Loading />;
  if (!user)
    return (
      <>
        <Login
          done={(u) => {
            setUser(u);
            navigate(u.role === 'STOCK' ? 'inventory' : 'pos');
          }}
        />
        {notice && (
          <div className={'toast ' + (notice.error ? 'toast-error' : '')} role="status">
            {notice.message}
          </div>
        )}
      </>
    );
  return (
    <div className="app-shell">
      <aside className={'sidebar ' + (mobile ? 'open' : '')}>
        <a href="#pos" className="brand" onClick={() => setMobile(false)}>
          <span className="brand-symbol">
            <UtensilsCrossed size={23} />
          </span>
          USnack<span className="brand-dot">.</span>
        </a>
        <div className="workspace-label">
          MI NEGOCIO <span>BOB</span>
        </div>
        <nav aria-label="Navegación principal">
          {allowed.map((p) => (
            <button
              key={p.id}
              className={page === p.id ? 'active' : ''}
              onClick={() => navigate(p.id)}
            >
              <p.icon size={20} />
              <span>{p.label}</span>
              {page === p.id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="avatar">{user.display_name[0]}</div>
          <div>
            <strong>{user.display_name}</strong>
            <small>
              {
                ({ ADMIN: 'Administrador', CASHIER: 'Cajero', STOCK: 'Inventario' } as Row)[
                  user.role
                ]
              }
            </small>
          </div>
          <button aria-label="Cerrar sesión" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-overlay"
          aria-label="Cerrar navegación"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="app-content">
        <header className="topbar">
          <div>
            <button
              className="mobile-menu icon-button"
              aria-label="Abrir navegación"
              onClick={() => setMobile(!mobile)}
            >
              <Menu />
            </button>
            <span className="breadcrumb">
              Mi negocio <ChevronRight size={14} />{' '}
              <strong>{pages.find((p) => p.id === page)?.label}</strong>
            </span>
          </div>
          <span className="header-date">
            {new Intl.DateTimeFormat('es-BO', {
              weekday: 'short',
              day: 'numeric',
              month: 'long',
              timeZone: 'America/La_Paz',
            }).format(new Date())}
          </span>
        </header>
        <main>
          {page === 'pos' ? (
            <POS toast={toast} openReceipt={setReceipt} />
          ) : page === 'dashboard' ? (
            <Dashboard navigate={navigate} />
          ) : page === 'sales' ? (
            <Sales toast={toast} openReceipt={setReceipt} />
          ) : page === 'menu' ? (
            <MenuPage toast={toast} />
          ) : page === 'inventory' ? (
            <Inventory toast={toast} />
          ) : page === 'purchases' ? (
            <Purchases toast={toast} />
          ) : page === 'expenses' ? (
            <Expenses toast={toast} />
          ) : page === 'receipts' ? (
            <Receipts open={setReceipt} />
          ) : page === 'reports' ? (
            <Reports toast={toast} />
          ) : page === 'users' ? (
            <UsersPage toast={toast} />
          ) : null}
        </main>
        <footer className="app-footer">
          <span>USnack · Gestión de ventas</span>
          <span>Comprobantes internos · Moneda BOB</span>
        </footer>
      </div>
      {notice && (
        <div className={'toast ' + (notice.error ? 'toast-error' : '')} role="status">
          {notice.error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
          <span>{notice.message}</span>
          <button aria-label="Cerrar aviso" onClick={() => setNotice(null)}>
            <X size={15} />
          </button>
        </div>
      )}
      {receipt && <Receipt id={receipt} close={() => setReceipt(null)} />}
    </div>
  );
}
