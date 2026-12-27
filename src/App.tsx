import Healthcare from './pages/Healthcare'
import HealthcareRegister from './pages/HealthcareRegister'
import Services from './pages/Services'
import ServiceRegister from './pages/ServiceRegister'
import ServiceInbox from './pages/ServiceInbox'
import ServiceProfile from './pages/ServiceProfile'
import ServiceTerms from './pages/ServiceTerms'
import { Routes, Route, Link, Navigate, useLocation } from 'react-router'
import { useEffect } from 'react'
import { CartProvider } from './lib/cart'
import ChatBot from './components/ChatBot'
import SponsoredBanner from './components/SponsoredBanner'
import PromotionPopup from './components/PromotionPopup'
import { floatingPromotionPage } from './lib/promotionPopup'
import AdminNavigationBridge from './components/AdminNavigationBridge'
import Home from './pages/Home'
import Sell from './pages/Sell'
import Affiliates from './pages/Affiliates'
import Verification from './pages/Verification'
import Food from './pages/Food'
import Restaurant from './pages/Restaurant'
import Cart from './pages/Cart'
import TrackOrder from './pages/TrackOrder'
import Returns from './pages/Returns'
import Privacy from './pages/Privacy'
import DeleteAccount from './pages/DeleteAccount'
import Terms from './pages/Terms'
import SearchResults from './pages/SearchResults'
import SellerListings from './pages/SellerListings'
import Admin from './pages/Admin'
import AdminDashboard from './pages/AdminDashboard'
import AdminLaunch from './pages/AdminLaunch'
import AdminListingsReview from './pages/AdminListingsReview'
import AdminDeliveriesSafe from './pages/AdminDeliveriesSafe'
import AdminAdsSafe from './pages/AdminAdsSafe'
import AdminMarketingCampaigns from './pages/AdminMarketingCampaigns'
import Unsubscribe from './pages/Unsubscribe'
import Promotions from './pages/Promotions'
import Catalog from './pages/Catalog'
import Boda from './pages/Boda'
import Pay from './pages/Pay'
import MyOrders from './pages/MyOrders'
import OrderDetails from './pages/OrderDetails'
import Account from './pages/Account'
import ProductDetail from './pages/ProductDetail'
import SouqHubs from './pages/SouqHubs'
import GroupBuying from './pages/GroupBuying'
import Deliveries from './pages/Deliveries'
import Notifications from './pages/Notifications'
import Preferences from './pages/Preferences'
import AccountSecurity from './pages/AccountSecurity'
import PaymentSettings from './pages/PaymentSettings'
import Addresses from './pages/Addresses'
import Wishlist from './pages/Wishlist'
import SellerPage from './pages/SellerPage'
import Plus from './pages/Plus'
import Support from './pages/Support'
import { isMalformedSupportPath } from './lib/supportLink'

function UnmatchedPage() {
  const { pathname } = useLocation()
  if (isMalformedSupportPath(pathname)) return <Navigate to="/support" replace />

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-5 py-16 text-neutral-900 dark:text-neutral-100">
      <h1 className="text-3xl font-extrabold">Page not found</h1>
      <p>This link may be incomplete or outdated. You can still visit our Help Centre or return to the market.</p>
      <Link to="/support" className="font-bold text-emerald-700 underline dark:text-emerald-400">Open Help Centre</Link>
      <Link to="/" className="font-bold text-emerald-700 underline dark:text-emerald-400">Return to UG Souq</Link>
    </main>
  )
}

export default function App() {
  const location = useLocation()
  const isAdminRoute = location.pathname.startsWith('/admin')
  const isSellerRoute = /^\/sell(\/|$)/.test(location.pathname)

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [location.pathname, location.search])

  return (
    <CartProvider>
      {!isAdminRoute && !isSellerRoute && !location.pathname.startsWith('/healthcare') && <ChatBot />}
      {!isAdminRoute && !isSellerRoute && !location.pathname.startsWith('/healthcare') && <PromotionPopup />}
      {floatingPromotionPage(location.pathname) && <SponsoredBanner />}
      {isAdminRoute && <AdminNavigationBridge />}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/healthcare" element={<Healthcare />} />
        <Route path="/healthcare/register" element={<HealthcareRegister />} />
        <Route path="/services" element={<Services />} />
        <Route path="/services/register" element={<ServiceRegister />} />
        <Route path="/services/inbox" element={<ServiceInbox />} />
        <Route path="/services/profile" element={<ServiceProfile />} />
        <Route path="/services/terms" element={<ServiceTerms />} />
        <Route path="/sell" element={<Sell />} />
        <Route path="/affiliates" element={<Affiliates />} />
        <Route path="/verification" element={<Verification />} />
        <Route path="/food" element={<Food />} />
        <Route path="/food/:slug" element={<Restaurant />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/track" element={<TrackOrder />} />
        <Route path="/orders" element={<MyOrders />} />
        <Route path="/orders/:code" element={<OrderDetails />} />
        <Route path="/unsubscribe" element={<Unsubscribe />} />
        <Route path="/account" element={<Account />} />
        <Route path="/deliveries" element={<Deliveries />} />
        <Route path="/returns" element={<Returns />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/search" element={<SearchResults />} />
        <Route path="/promotions" element={<Promotions />} />
        <Route path="/sell/listings" element={<SellerListings />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/admin/launch" element={<AdminLaunch />} />
        <Route path="/admin/operations" element={<Admin />} />
        <Route path="/admin/listings" element={<AdminListingsReview />} />
        <Route path="/admin/deliveries" element={<AdminDeliveriesSafe />} />
        <Route path="/admin/ads" element={<AdminAdsSafe />} />
        <Route path="/admin/marketing" element={<AdminMarketingCampaigns />} />
        <Route path="/catalog" element={<Catalog />} />
        <Route path="/product/:slug" element={<ProductDetail />} />
        <Route path="/seller/:id" element={<SellerPage />} />
        <Route path="/mall" element={<Catalog />} />
        <Route path="/boda" element={<Boda />} />
        <Route path="/pay" element={<Pay />} />
        <Route path="/hubs" element={<SouqHubs />} />
        <Route path="/group-buying" element={<GroupBuying />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/preferences" element={<Preferences />} />
        <Route path="/account-security" element={<AccountSecurity />} />
        <Route path="/payment-settings" element={<PaymentSettings />} />
        <Route path="/addresses" element={<Addresses />} />
        <Route path="/wishlist" element={<Wishlist />} />
        <Route path="/plus" element={<Plus />} />
        <Route path="/support" element={<Support />} />
        <Route path="*" element={<UnmatchedPage />} />
      </Routes>
    </CartProvider>
  )
}

