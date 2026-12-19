import { useEffect, useRef, useState } from 'react'
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth'
import {
  collection, doc, getDocFromServer, onSnapshot,
  updateDoc, addDoc, serverTimestamp
} from 'firebase/firestore'
import { auth, db } from './firebase'
import { seedProducts } from './seedProducts'
import './App.css'

const byNewest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)

const emptyProduct = {
  name: '', category: 'Purifiers', description: '',
  retailPrice: '', wholesalePrice: '', imageUrl: ''
}

// EmailJS (free): sends an email to the customer when the order status changes
const EMAILJS = {
  serviceId: 'service_v3c5yci',
  templateId: 'template_yr2fwcs',
  publicKey: 'CTjSzYjpzLeOK3qks'
}

const sendStatusEmail = async (toEmail, orderId, status) => {
  try {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: EMAILJS.serviceId,
        template_id: EMAILJS.templateId,
        user_id: EMAILJS.publicKey,
        template_params: { to_email: toEmail, order_id: orderId, status }
      })
    })
    if (!res.ok) console.error('EmailJS error:', res.status, await res.text())
    return res.ok
  } catch (err) {
    console.error('Email failed', err)
    return false
  }
}
const sendPush = async (token, orderId, status) => {
  try {
    const res = await fetch('https://admin-blue-kappa-19.vercel.app/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        title: 'Order update',
        body: `Your order is now ${status}.`
      })
    })
    return res.ok
  } catch (err) {
    console.error('Push failed', err)
    return false
  }
}

function App() {
  const [user, setUser] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [checking, setChecking] = useState(true)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)

  const [users, setUsers] = useState([])
  const [products, setProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [services, setServices] = useState([])
  const [activeTab, setActiveTab] = useState('overview')
  const [search, setSearch] = useState('')
  const [product, setProduct] = useState(emptyProduct)

  const verificationRun = useRef(0)

  // ADMIN CHECK: users/{UID} must have role "admin"
  useEffect(() => {
    let active = true

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const run = ++verificationRun.current
      if (!active) return

      setChecking(true)
      setError('')
      setUser(currentUser)
      setIsAdmin(false)

      if (!currentUser) {
        setChecking(false)
        setUsers([]); setProducts([]); setOrders([]); setServices([])
        return
      }

      try {
        await currentUser.getIdToken(true)
        if (!active || run !== verificationRun.current) return

        const ref = doc(db, 'users', currentUser.uid)
        const snap = await getDocFromServer(ref)
        if (!active || run !== verificationRun.current) return

        if (!snap.exists()) {
          setError(`User document not found: ${ref.path}`)
          return
        }

        const role = String(snap.data().role || '').trim().toLowerCase()
        if (role !== 'admin') {
          setError(`Your role is "${role || 'missing'}". Expected: admin.`)
          return
        }

        setIsAdmin(true)
      } catch (err) {
        if (!active || run !== verificationRun.current) return
        setIsAdmin(false)
        setError(
          err.code === 'permission-denied'
            ? 'Firestore permission denied. Check your security rules.'
            : `Admin check failed: ${err.code || 'ERROR'} - ${err.message}`
        )
      } finally {
        if (active && run === verificationRun.current) setChecking(false)
      }
    })

    return () => {
      active = false
      verificationRun.current++
      unsubscribe()
    }
  }, [])

  // LIVE DATA (updates without refresh)
  useEffect(() => {
    if (!user || !isAdmin) return

    const listen = (name, setter, sort, onNew) => {
      let first = true
      return onSnapshot(
        collection(db, name),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          setter(sort ? rows.sort(sort) : rows)
          if (onNew && !first && snap.docChanges().some((c) => c.type === 'added')) onNew()
          first = false
        },
        (err) => setError(`${name} error: ${err.code || 'ERROR'} - ${err.message}`)
      )
    }

    const stops = [
      listen('users', setUsers),
      listen('products', setProducts),
      listen('orders', setOrders, byNewest, () => setNotice('New order received!')),
      listen('services', setServices, byNewest)
    ]

    return () => stops.forEach((stop) => stop())
  }, [user, isAdmin])

  const handleLogin = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (err) {
      setError(`Login failed: ${err.code || 'ERROR'} - ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = async () => {
    try {
      await signOut(auth)
      setIsAdmin(false); setUser(null)
      setError(''); setNotice(''); setPassword(''); setEmail('')
      setActiveTab('overview')
    } catch (err) {
      setError(err.message)
    }
  }

    const updateStatus = async (collectionName, id, status) => {
    try {
      setError('')
      await updateDoc(doc(db, collectionName, id), { status })

      // Email + push the customer when an order status changes
      if (collectionName === 'orders') {
        const order = orders.find((o) => o.id === id)
        let msg = `Order ${status}.`
        if (order?.customerEmail) {
          const sent = await sendStatusEmail(order.customerEmail, id, status)
          msg += sent ? ` Email sent to ${order.customerEmail}.` : ' (Email could not be sent.)'
        }
        const owner = users.find((u) => u.id === order?.uid)
        if (owner?.expoPushToken) {
          const pushed = await sendPush(owner.expoPushToken, id, status)
          msg += pushed ? ' Push sent.' : ' (Push could not be sent.)'
        }
        setNotice(msg)
      }
    } catch (err) {
      setError(`Update failed: ${err.code || 'ERROR'} - ${err.message}`)
    }
  }
  const loadSamples = async () => {
    try {
      setError('')
      const count = await seedProducts()
      setNotice(`${count} sample products loaded.`)
    } catch (err) {
      setError(`Seeding failed: ${err.code || 'ERROR'} - ${err.message}`)
    }
  }

  const addProduct = async (e) => {
    e.preventDefault()
    setError('')

    const retail = Number(product.retailPrice)
    const wholesale = Number(product.wholesalePrice)

    if (!product.name.trim() || !(retail > 0) || !(wholesale > 0)) {
      setError('Enter a product name and valid prices.')
      return
    }
    if (wholesale >= retail) {
      setError('Wholesale price must be lower than the retail price.')
      return
    }

    try {
      await addDoc(collection(db, 'products'), {
        name: product.name.trim(),
        category: product.category,
        description: product.description.trim(),
        retailPrice: retail,
        wholesalePrice: wholesale,
        imageUrl: product.imageUrl.trim(),
        stock: 50,
        createdAt: serverTimestamp()
      })
      setProduct(emptyProduct)
      setNotice('Product saved.')
      setActiveTab('products')
    } catch (err) {
      setError(`Product creation failed: ${err.code || 'ERROR'} - ${err.message}`)
    }
  }

  const dealers = users.filter((u) => u.role === 'dealer')
  const customers = users.filter((u) => u.role === 'customer')
  const pendingDealers = dealers.filter((u) => u.status === 'pending')
  const openServices = services.filter((s) => (s.status || 'open') === 'open')
  const shownProducts = products
    .filter((p) => (p.name || '').toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))

  const titles = {
    overview: 'Dashboard Overview',
    orders: 'Order Management',
    services: 'Service Desk',
    dealers: 'Dealer Management',
    customers: 'Customer Management',
    products: 'Product Management',
    'add-product': 'Add New Product'
  }

  if (checking) return <div className="center-screen">Checking admin access...</div>

  // LOGIN PAGE
  if (!user) {
    return (
      <div className="login-page">
        <form className="login-card" onSubmit={handleLogin}>
          <div className="brand-icon">W</div>
          <h1>Water Purifier Store</h1>
          <p className="muted">Admin Dashboard</p>

          {error && <div className="error-message">{error}</div>}

          <label>Email address</label>
          <input type="email" placeholder="Admin email" value={email}
            onChange={(e) => setEmail(e.target.value)} required />

          <label>Password</label>
          <input type="password" placeholder="Enter password" value={password}
            onChange={(e) => setPassword(e.target.value)} required />

          <button className="primary-button" disabled={loading}>
            {loading ? 'Signing in...' : 'Login as Admin'}
          </button>
        </form>
      </div>
    )
  }

  // NOT AN ADMIN
  if (!isAdmin) {
    return (
      <div className="login-page">
        <div className="login-card">
          <h2>Admin access required</h2>
          <p className="muted">This account is not an administrator.</p>
          <p>Logged in as: <strong>{user.email}</strong></p>
          {error && <div className="error-message">{error}</div>}
          <button className="primary-button" onClick={handleLogout}>Logout</button>
        </div>
      </div>
    )
  }

  // DASHBOARD
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-icon">W</div>
          <div>
            <strong>Water Purifier</strong>
            <small>Administration</small>
          </div>
        </div>

        <nav>
          {[
            ['overview', '◫  Overview'],
            ['orders', `☰  Orders (${orders.length})`],
            ['services', `⚙  Service Desk (${openServices.length})`],
            ['dealers', '♙  Dealers'],
            ['customers', '♧  Customers'],
            ['products', '▣  Products'],
            ['add-product', '+  Add Product']
          ].map(([key, label]) => (
            <button key={key}
              className={activeTab === key ? 'nav-active' : ''}
              onClick={() => { setActiveTab(key); setNotice(''); setError('') }}>
              {label}
            </button>
          ))}
        </nav>

        <button className="logout-button" onClick={handleLogout}>↪  Logout</button>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <h1>{titles[activeTab]}</h1>
            <p className="muted">Manage your water purifier business</p>
          </div>
          <div className="admin-profile">
            <span>{user.email}</span>
            <div className="avatar">A</div>
          </div>
        </header>

        {error && <div className="error-message">{error}</div>}
        {notice && <div className="success-message">{notice}</div>}

        {/* OVERVIEW */}
        {activeTab === 'overview' && (
          <>
            <section className="stats-grid">
              <div className="stat-card"><span>Total Orders</span><h2>{orders.length}</h2></div>
              <div className="stat-card"><span>Open Service Requests</span><h2>{openServices.length}</h2></div>
              <div className="stat-card"><span>Pending Dealers</span><h2>{pendingDealers.length}</h2></div>
              <div className="stat-card"><span>Total Products</span><h2>{products.length}</h2></div>
            </section>

            <section className="panel">
              <div className="panel-heading">
                <h2>Dealer Approval Requests</h2>
                <button className="light-button" onClick={() => setActiveTab('dealers')}>View all</button>
              </div>

              {pendingDealers.length === 0 ? (
                <p className="empty-message">No pending dealer requests.</p>
              ) : (
                pendingDealers.map((dealer) => (
                  <div className="dealer-row" key={dealer.id}>
                    <div>
                      <strong>{dealer.email}</strong>
                      <small>Awaiting approval</small>
                    </div>
                    <div className="actions">
                      <button className="approve-button"
                        onClick={() => updateStatus('users', dealer.id, 'approved')}>Approve</button>
                      <button className="reject-button"
                        onClick={() => updateStatus('users', dealer.id, 'rejected')}>Reject</button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </>
        )}

        {/* ORDERS */}
        {activeTab === 'orders' && (
          <section className="panel">
            <h2>Orders</h2>
            {orders.length === 0 ? (
              <p className="empty-message">No orders yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Order ID</th><th>Customer</th><th>Type</th><th>Items</th>
                      <th>Total</th><th>Payment</th><th>Address</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td><code>{o.id}</code></td>
                        <td>{o.customerEmail}</td>
                        <td>{o.role === 'dealer' ? 'Dealer (bulk)' : 'Customer'}</td>
                        <td>{o.items?.map((i) => `${i.name} x${i.qty}`).join(', ')}</td>
                        <td>₹{o.total}</td>
                        <td>
                          <span className={`status ${o.paymentStatus === 'paid' ? 'approved' : 'pending'}`}>
                            {o.paymentStatus || 'pending'}
                          </span>
                          {o.razorpayPaymentId && <small>{o.razorpayPaymentId}</small>}
                        </td>
                        <td>{o.address}</td>
                        <td>
                          <select value={o.status || 'placed'}
                            onChange={(e) => updateStatus('orders', o.id, e.target.value)}>
                            <option>placed</option>
                            <option>shipped</option>
                            <option>delivered</option>
                            <option>cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* SERVICE DESK */}
        {activeTab === 'services' && (
          <section className="panel">
            <h2>Service Requests</h2>
            {services.length === 0 ? (
              <p className="empty-message">No service requests yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Customer</th><th>Service</th><th>Date</th><th>Notes</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {services.map((s) => (
                      <tr key={s.id}>
                        <td>{s.customerEmail}</td>
                        <td>{s.type}</td>
                        <td>{s.date}</td>
                        <td>{s.notes}</td>
                        <td>
                          <select value={s.status || 'open'}
                            onChange={(e) => updateStatus('services', s.id, e.target.value)}>
                            <option>open</option>
                            <option>scheduled</option>
                            <option>completed</option>
                            <option>cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* DEALERS */}
        {activeTab === 'dealers' && (
          <section className="panel">
            <h2>Registered Dealers</h2>
            {dealers.length === 0 ? (
              <p className="empty-message">No dealers registered yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Email</th><th>Status</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {dealers.map((dealer) => (
                      <tr key={dealer.id}>
                        <td>{dealer.email}</td>
                        <td>
                          <span className={`status ${dealer.status}`}>{dealer.status || 'unknown'}</span>
                        </td>
                        <td>
                          <div className="actions">
                            {dealer.status !== 'approved' && (
                              <button className="approve-button"
                                onClick={() => updateStatus('users', dealer.id, 'approved')}>Approve</button>
                            )}
                            {dealer.status !== 'rejected' && (
                              <button className="reject-button"
                                onClick={() => updateStatus('users', dealer.id, 'rejected')}>Reject</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* CUSTOMERS */}
        {activeTab === 'customers' && (
          <section className="panel">
            <h2>Registered Customers</h2>
            {customers.length === 0 ? (
              <p className="empty-message">No customers registered yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Email</th><th>Account Status</th></tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td>{c.email}</td>
                        <td><span className="status approved">{c.status || 'approved'}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* PRODUCTS */}
        {activeTab === 'products' && (
          <section className="panel">
            <div className="panel-heading">
              <h2>Products ({products.length})</h2>
              <div className="actions">
                <input className="search" placeholder="Search products..."
                  value={search} onChange={(e) => setSearch(e.target.value)} />
                <button className="light-button" onClick={loadSamples}>Load 54 Sample Products</button>
                <button onClick={() => setActiveTab('add-product')}>+ Add Product</button>
              </div>
            </div>

            {shownProducts.length === 0 ? (
              <p className="empty-message">No products found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Image</th><th>Product</th><th>Category</th><th>Retail</th><th>Wholesale</th></tr>
                  </thead>
                  <tbody>
                    {shownProducts.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.imageUrl
                            ? <img className="thumb" src={item.imageUrl} alt={item.name} />
                            : <div className="thumb empty">-</div>}
                        </td>
                        <td>
                          <strong>{item.name}</strong>
                          <small>{item.description}</small>
                        </td>
                        <td>{item.category}</td>
                        <td>₹{item.retailPrice}</td>
                        <td>₹{item.wholesalePrice}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* ADD PRODUCT */}
        {activeTab === 'add-product' && (
          <section className="panel form-panel">
            <h2>Product Details</h2>
            <form onSubmit={addProduct}>
              <label>Product Name</label>
              <input value={product.name}
                onChange={(e) => setProduct({ ...product, name: e.target.value })}
                placeholder="Example: RO Water Purifier" required />

              <label>Category</label>
              <select value={product.category}
                onChange={(e) => setProduct({ ...product, category: e.target.value })}>
                <option>Purifiers</option>
                <option>Dispensers</option>
                <option>Pumps</option>
                <option>Filters</option>
                <option>Spares</option>
              </select>

              <label>Description</label>
              <textarea value={product.description}
                onChange={(e) => setProduct({ ...product, description: e.target.value })}
                placeholder="Enter product description" />

              <div className="price-grid">
                <div>
                  <label>Customer Retail Price (₹)</label>
                  <input type="number" min="1" value={product.retailPrice}
                    onChange={(e) => setProduct({ ...product, retailPrice: e.target.value })}
                    placeholder="15000" required />
                </div>
                <div>
                  <label>Dealer Wholesale Price (₹)</label>
                  <input type="number" min="1" value={product.wholesalePrice}
                    onChange={(e) => setProduct({ ...product, wholesalePrice: e.target.value })}
                    placeholder="12000" required />
                </div>
              </div>

              <label>Image URL (Cloudinary or ImgBB)</label>
              <input value={product.imageUrl}
                onChange={(e) => setProduct({ ...product, imageUrl: e.target.value })}
                placeholder="https://..." />

              <button className="primary-button" type="submit">Save Product</button>
            </form>
          </section>
        )}
      </main>
    </div>
  )
}

export default App