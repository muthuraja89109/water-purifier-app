import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TextInput, Button, Alert, StyleSheet, Platform,
  FlatList, Image, TouchableOpacity, ScrollView, Modal
} from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut
} from 'firebase/auth';
import {
  doc, setDoc, onSnapshot, collection, addDoc, query, where, serverTimestamp
} from 'firebase/firestore';
import { auth, db } from './firebase';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import RazorpayCheckout from './RazorpayCheckout';

const API = 'https://admin-blue-kappa-19.vercel.app/api';

if (Platform.OS === 'web') {
  Alert.alert = (title, message) => window.alert(title + '\n' + (message || ''));
}

const CATEGORIES = ['All', 'Purifiers', 'Dispensers', 'Pumps', 'Filters', 'Spares'];
const newest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const insets = useSafeAreaInsets();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [services, setServices] = useState([]);
  const [cart, setCart] = useState({});
  const [tab, setTab] = useState('shop');

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // Register this signed-in user's Android device for order push notifications.
    // Register this signed-in user's Android device for order push notifications.
  useEffect(() => {
    if (!user || Platform.OS === 'web') return;

    let cancelled = false;

    const registerPushToken = async () => {
      try {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Order updates',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#0284c7',
        });

        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;

        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }

        if (finalStatus !== 'granted') {
          Alert.alert('Push', 'Notification permission not granted');
          return;
        }

        const projectId =
          Constants?.expoConfig?.extra?.eas?.projectId ??
          Constants?.easConfig?.projectId;

        if (!projectId) {
          throw new Error('EAS project ID was not found in app.json.');
        }

        const expoPushToken = (
          await Notifications.getExpoPushTokenAsync({ projectId })
        ).data;

        if (cancelled) return;

        await setDoc(
          doc(db, 'users', user.uid),
          {
            expoPushToken,
            pushTokenUpdatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        Alert.alert('Push', 'Token saved');
      } catch (error) {
        Alert.alert('Push setup error', String(error?.message || error));
      }
    };

    registerPushToken();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) {
      setProfile(null); setOrders([]); setServices([]); setCart({});
      return;
    }
    const stops = [
      onSnapshot(doc(db, 'users', user.uid), (s) => setProfile(s.data())),
      onSnapshot(collection(db, 'products'), (s) =>
        setProducts(s.docs.map((d) => ({ id: d.id, ...d.data() })))),
      onSnapshot(query(collection(db, 'orders'), where('uid', '==', user.uid)), (s) =>
        setOrders(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newest))),
      onSnapshot(query(collection(db, 'services'), where('uid', '==', user.uid)), (s) =>
        setServices(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newest)))
    ];
    return () => stops.forEach((stop) => stop());
  }, [user]);

  if (!user) return <AuthScreen insets={insets} />;

  const isDealer = profile?.role === 'dealer';
  const dealerApproved = isDealer && profile?.status === 'approved';
  const priceOf = (p) => (dealerApproved ? p.wholesalePrice : p.retailPrice);

  const addToCart = (id, qty = 1) =>
    setCart((c) => ({ ...c, [id]: (c[id] || 0) + qty }));
  const changeQty = (id, qty) =>
    setCart((c) => {
      const next = { ...c };
      if (qty <= 0) delete next[id]; else next[id] = qty;
      return next;
    });

  const cartCount = Object.values(cart).reduce((a, b) => a + b, 0);

  return (
    <View style={s.app}>
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <Text style={s.headerTitle}>Water Purifier Store</Text>
        {isDealer && (
          <Text style={s.badge}>
            {dealerApproved ? 'Dealer - wholesale prices' : 'Dealer - awaiting approval'}
          </Text>
        )}
      </View>

      <View style={s.body}>
        {tab === 'shop' && (
          <Shop products={products} priceOf={priceOf} addToCart={addToCart}
            dealerApproved={dealerApproved} />
        )}
        {tab === 'cart' && (
          <Cart products={products} cart={cart} priceOf={priceOf} changeQty={changeQty}
            user={user} profile={profile} clear={() => setCart({})} goOrders={() => setTab('orders')} />
        )}
        {tab === 'orders' && <Orders orders={orders} />}
        {tab === 'service' && <Service user={user} services={services} />}
        {tab === 'profile' && <Profile user={user} profile={profile} />}
      </View>

      <View style={[s.tabs, { paddingBottom: insets.bottom }]}>
        {[
          ['shop', 'Shop'], ['cart', `Cart (${cartCount})`], ['orders', 'Orders'],
          ['service', 'Service'], ['profile', 'Profile']
        ].map(([key, label]) => (
          <TouchableOpacity key={key} style={s.tab} onPress={() => setTab(key)}>
            <Text style={[s.tabText, tab === key && s.tabActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/* ---------------- LOGIN / SIGN UP ---------------- */
function AuthScreen({ insets }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const login = () =>
    signInWithEmailAndPassword(auth, email.trim(), password)
      .catch((e) => Alert.alert('Login failed', e.message));

  const register = async (role) => {
    try {
      const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await setDoc(doc(db, 'users', res.user.uid), {
        email: res.user.email,
        role,
        status: role === 'dealer' ? 'pending' : 'approved'
      });
    } catch (e) {
      Alert.alert('Sign up failed', e.message);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[s.authBox, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={s.title}>Water Purifier Store</Text>
      <TextInput style={s.input} placeholder="Email" value={email}
        onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <TextInput style={s.input} placeholder="Password (6+ characters)" value={password}
        onChangeText={setPassword} secureTextEntry />
      <Button title="Login" onPress={login} />
      <Button title="Sign up as Customer" onPress={() => register('customer')} />
      <Button title="Sign up as Dealer" onPress={() => register('dealer')} color="#ea580c" />
    </ScrollView>
  );
}

/* ---------------- SHOP ---------------- */
function Shop({ products, priceOf, addToCart, dealerApproved }) {
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');

  const list = useMemo(
    () =>
      products
        .filter((p) => category === 'All' || p.category === category)
        .filter((p) => (p.name || '').toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [products, category, search]
  );

  return (
    <View style={{ flex: 1 }}>
      <TextInput style={[s.input, { margin: 12 }]} placeholder="Search products..."
        value={search} onChangeText={setSearch} />
      <View style={{ height: 44 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
          {CATEGORIES.map((c) => (
            <TouchableOpacity key={c} onPress={() => setCategory(c)}
              style={[s.chip, category === c && s.chipActive]}>
              <Text style={category === c ? s.chipTextActive : s.chipText}>{c}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={list}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        ListEmptyComponent={<Text style={s.empty}>No products found.</Text>}
        renderItem={({ item }) => (
          <View style={s.card}>
            <Image source={{ uri: item.imageUrl }} style={s.cardImage} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{item.name}</Text>
              <Text style={s.muted}>{item.category}</Text>
              <Text style={s.price}>
                ₹{priceOf(item)}
                {dealerApproved && <Text style={s.strike}>  ₹{item.retailPrice}</Text>}
              </Text>
              <View style={s.row}>
                <Button title="Add to cart" onPress={() => addToCart(item.id)} />
                {dealerApproved && (
                  <Button title="+10 bulk" color="#ea580c" onPress={() => addToCart(item.id, 10)} />
                )}
              </View>
            </View>
          </View>
        )}
      />
    </View>
  );
}/* ---------------- MAP ADDRESS PICKER (OpenStreetMap, free) ---------------- */
const mapHtml = (lat, lng) => `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#map{height:100%;margin:0}</style></head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map = L.map('map').setView([${lat}, ${lng}], 14);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
var marker = L.marker([${lat}, ${lng}]).addTo(map);
map.on('click', function (e) {
  marker.setLatLng(e.latlng);
  window.ReactNativeWebView.postMessage(JSON.stringify({ lat: e.latlng.lat, lng: e.latlng.lng }));
});
</script></body></html>`;

function MapPicker({ visible, onClose, onPick }) {
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  const reverse = async (lat, lng) => {
    setBusy(true);
    let address = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
        { headers: { 'Accept-Language': 'en', 'User-Agent': 'WaterPurifierStore/1.0' } }
      );
      const j = await r.json();
      if (j.display_name) address = j.display_name;
    } catch (e) {
      // keep the coordinates as the address if lookup fails
    }
    setPicked({ lat, lng, address });
    setBusy(false);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: '#fff' }}>
        <Text style={[s.title, { padding: 12 }]}>Tap the map to pick your address</Text>
        <WebView
          style={{ flex: 1 }}
          originWhitelist={['*']}
          javaScriptEnabled
          source={{ html: mapHtml(13.0827, 80.2707), baseUrl: 'https://admin-blue-kappa-19.vercel.app' }}
          onMessage={(e) => {
            try {
              const { lat, lng } = JSON.parse(e.nativeEvent.data);
              reverse(lat, lng);
            } catch (err) {}
          }}
        />
        <View style={{ padding: 12, gap: 8, paddingBottom: insets.bottom + 12 }}>
          <Text>{busy ? 'Finding address...' : picked ? picked.address : 'No location selected yet'}</Text>
          <Button title="Use this address" disabled={!picked}
            onPress={() => { onPick(picked); onClose(); }} />
          <Button title="Close" color="#64748b" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/* ---------------- CART + CHECKOUT ---------------- */
function Cart({ products, cart, priceOf, changeQty, user, profile, clear, goOrders }) {
  const [address, setAddress] = useState('');
  const [loc, setLoc] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [rzpOrder, setRzpOrder] = useState(null);
  const [showRzp, setShowRzp] = useState(false);

  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ product: products.find((p) => p.id === id), qty }))
    .filter((l) => l.product);
  const total = lines.reduce((sum, l) => sum + priceOf(l.product) * l.qty, 0);

  const openMap = () => {
    if (Platform.OS === 'web') {
      return Alert.alert('Map works on the Android app', 'Open the APK on your phone.');
    }
    setMapOpen(true);
  };

  // Step 1: create a Razorpay order on the Vercel backend, then open checkout
  const startPayment = async () => {
    if (lines.length === 0) return Alert.alert('Cart is empty');
    if (!address.trim()) return Alert.alert('Enter a delivery address');
    if (Platform.OS === 'web') {
      return Alert.alert('Payment works on the Android app', 'Open this in Expo Go on your phone.');
    }
    setPlacing(true);
    try {
      const r = await fetch(`${API}/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: total, receipt: `rcpt_${Date.now()}` })
      });
      const data = await r.json();
      if (!r.ok || !data.orderId) throw new Error(data.error || 'Could not start payment');
      setRzpOrder(data);
      setShowRzp(true);
    } catch (e) {
      Alert.alert('Payment error', e.message);
    } finally {
      setPlacing(false);
    }
  };

  // Step 2: payment done -> verify signature -> save paid order to Firestore
  const onPaid = async (payment) => {
    setShowRzp(false);
    setPlacing(true);
    try {
      const v = await fetch(`${API}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payment)
      }).then((x) => x.json());
      if (!v.verified) throw new Error('Payment verification failed');

      await addDoc(collection(db, 'orders'), {
        uid: user.uid,
        customerEmail: user.email,
        role: profile?.role || 'customer',
        items: lines.map((l) => ({
          productId: l.product.id,
          name: l.product.name,
          price: priceOf(l.product),
          qty: l.qty
        })),
        total,
        address: address.trim(),
        lat: loc?.lat ?? null,
        lng: loc?.lng ?? null,
        status: 'placed',
        paymentStatus: 'paid',
        razorpayPaymentId: payment.razorpay_payment_id,
        razorpayOrderId: payment.razorpay_order_id,
        createdAt: serverTimestamp()
      });
      clear();
      setAddress('');
      setLoc(null);
      setRzpOrder(null);
      Alert.alert('Payment successful', 'Your order has been placed!');
      goOrders();
    } catch (e) {
      Alert.alert('Order failed', e.message);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Your Cart</Text>
        {lines.length === 0 && <Text style={s.empty}>Your cart is empty.</Text>}

        {lines.map(({ product, qty }) => (
          <View key={product.id} style={s.card}>
            <Image source={{ uri: product.imageUrl }} style={s.cardImageSmall} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{product.name}</Text>
              <Text style={s.price}>₹{priceOf(product)} x {qty}</Text>
              <View style={s.row}>
                <Button title="-" onPress={() => changeQty(product.id, qty - 1)} />
                <Text style={s.qty}>{qty}</Text>
                <Button title="+" onPress={() => changeQty(product.id, qty + 1)} />
                <Button title="Remove" color="#dc2626" onPress={() => changeQty(product.id, 0)} />
              </View>
            </View>
          </View>
        ))}

        {lines.length > 0 && (
          <>
            <Text style={s.total}>Total: ₹{total}</Text>
            <Button title="Pick address on map" onPress={openMap} color="#0f766e" />
            <TextInput style={[s.input, { minHeight: 70 }]} placeholder="Delivery address"
              value={address} onChangeText={setAddress} multiline />
            {loc && <Text style={s.muted}>Map location saved ({loc.lat.toFixed(4)}, {loc.lng.toFixed(4)})</Text>}
            <Button title={placing ? 'Please wait...' : `Pay ₹${total} & Place Order`}
              onPress={startPayment} disabled={placing} />
          </>
        )}
      </ScrollView>

      <MapPicker
        visible={mapOpen}
        onClose={() => setMapOpen(false)}
        onPick={(p) => { setAddress(p.address); setLoc({ lat: p.lat, lng: p.lng }); }}
      />

      <RazorpayCheckout
        visible={showRzp}
        order={rzpOrder}
        user={{ email: user.email }}
        onSuccess={onPaid}
        onCancel={() => setShowRzp(false)}
      />
    </>
  );
}/* ---------------- ORDER HISTORY ---------------- */
function Orders({ orders }) {
  return (
    <FlatList
      data={orders}
      keyExtractor={(o) => o.id}
      contentContainerStyle={{ padding: 12, gap: 10 }}
      ListHeaderComponent={<Text style={s.title}>Order History</Text>}
      ListEmptyComponent={<Text style={s.empty}>No orders yet.</Text>}
      renderItem={({ item }) => (
        <View style={s.orderCard}>
          <Text style={s.cardTitle}>Order {item.id}</Text>
          <Text style={s.muted}>
            {item.createdAt?.seconds
              ? new Date(item.createdAt.seconds * 1000).toLocaleString()
              : 'Just now'}
          </Text>
          {item.items?.map((i, idx) => (
            <Text key={idx}>{i.name} x {i.qty} - ₹{i.price * i.qty}</Text>
          ))}
          <Text style={s.price}>Total: ₹{item.total}</Text>
          <Text style={s.status}>Status: {item.status}</Text>
          <Text style={s.muted}>Payment: {item.paymentStatus}</Text>
          {!!item.address && <Text style={s.muted}>Deliver to: {item.address}</Text>}
        </View>
      )}
    />
  );
}

/* ---------------- SERVICE BOOKING ---------------- */
function Service({ user, services }) {
  const [type, setType] = useState('Installation');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');

  const book = async () => {
    if (!date.trim()) return Alert.alert('Enter a preferred date (example: 2026-12-25)');
    try {
      await addDoc(collection(db, 'services'), {
        uid: user.uid,
        customerEmail: user.email,
        type,
        date: date.trim(),
        notes: notes.trim(),
        status: 'open',
        createdAt: serverTimestamp()
      });
      setDate(''); setNotes('');
      Alert.alert('Service booked', 'We will contact you soon.');
    } catch (e) {
      Alert.alert('Booking failed', e.message);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>Book a Service</Text>
      <View style={s.row}>
        {['Installation', 'Repair', 'Filter change'].map((t) => (
          <TouchableOpacity key={t} onPress={() => setType(t)}
            style={[s.chip, type === t && s.chipActive]}>
            <Text style={type === t ? s.chipTextActive : s.chipText}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextInput style={s.input} placeholder="Preferred date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <TextInput style={[s.input, { minHeight: 70 }]} placeholder="Notes" value={notes}
        onChangeText={setNotes} multiline />
      <Button title="Book Service" onPress={book} />

      <Text style={[s.title, { marginTop: 16 }]}>My Bookings</Text>
      {services.length === 0 && <Text style={s.empty}>No bookings yet.</Text>}
      {services.map((sv) => (
        <View key={sv.id} style={s.orderCard}>
          <Text style={s.cardTitle}>{sv.type} - {sv.date}</Text>
          <Text style={s.muted}>{sv.notes}</Text>
          <Text style={s.status}>Status: {sv.status}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

/* ---------------- PROFILE ---------------- */
function Profile({ user, profile }) {
  return (
    <View style={{ padding: 16, gap: 10 }}>
      <Text style={s.title}>Profile</Text>
      <Text>Email: {user.email}</Text>
      <Text>Role: {profile?.role}</Text>
      <Text>Status: {profile?.status}</Text>
      <Button title="Logout" onPress={() => signOut(auth)} />
    </View>
  );
}

/* ---------------- STYLES ---------------- */
const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#f1f5f9' },
  header: { backgroundColor: '#0284c7', paddingBottom: 12, paddingHorizontal: 16 },
  headerTitle: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  badge: { color: '#fef3c7', marginTop: 4 },
  body: { flex: 1 },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#e2e8f0' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabText: { color: '#64748b', fontSize: 12 },
  tabActive: { color: '#0284c7', fontWeight: 'bold' },
  authBox: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 12 },
  title: { fontSize: 22, fontWeight: 'bold' },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 12, backgroundColor: '#fff' },
  card: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 12, padding: 10 },
  cardImage: { width: 100, height: 100, borderRadius: 8, backgroundColor: '#e2e8f0' },
  cardImageSmall: { width: 70, height: 70, borderRadius: 8, backgroundColor: '#e2e8f0' },
  cardTitle: { fontWeight: 'bold', fontSize: 15 },
  muted: { color: '#64748b' },
  price: { color: '#0284c7', fontWeight: 'bold', fontSize: 16, marginVertical: 4 },
  strike: { color: '#94a3b8', textDecorationLine: 'line-through', fontSize: 13, fontWeight: 'normal' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  qty: { fontSize: 16, minWidth: 24, textAlign: 'center' },
  total: { fontSize: 20, fontWeight: 'bold', marginTop: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#e2e8f0' },
  chipActive: { backgroundColor: '#0284c7' },
  chipText: { color: '#334155' },
  chipTextActive: { color: '#fff' },
  empty: { color: '#64748b', textAlign: 'center', marginTop: 24 },
  orderCard: { backgroundColor: '#fff', borderRadius: 12, padding: 12, gap: 3 },
  status: { color: '#16a34a', fontWeight: 'bold', textTransform: 'capitalize' }
});