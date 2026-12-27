import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useCredits } from "@/hooks/useCredits";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Link } from "wouter";
import { ArrowLeft, Check, Zap, Crown, Coins, RefreshCcw, Star } from "lucide-react";

const PRICING_TIERS = [
  {
    id: "free",
    name: "Free",
    description: "Learn and chat with approved free AI providers",
    priceNaira: 0,
    credits: "No recurring credit allowance",
    features: [
      "LENORY Free Mode for ordinary simple chat",
      "5 projects",
      "Basic Knowledge Base and learning workspace",
      "Limited CBT and Study Plan generation",
      "3 image generations every 28 days",
      "3 image edits every 28 days",
      "3 Live AI sessions every 28 days",
      "Buy credits whenever you need paid AI services",
    ],
    popular: false,
    cta: "Current Plan",
  },
  {
    id: "pro",
    name: "Pro",
    description: "Expanded learning tools and advanced workspace",
    priceNaira: 5000,
    credits: "AI credits purchased separately",
    features: [
      "Exactly 30 days of Pro access",
      "LENORY Paid Mode eligibility",
      "20 projects and expanded workspace limits",
      "Website Builder access",
      "Secure Automation Engine access",
      "Full CBT and exam preparation features",
      "Expanded Knowledge Base uploads (15 files/minute)",
      "Priority access to selected tools",
      "No automatic daily or monthly credits",
    ],
    popular: true,
    cta: "Get Pro",
  },
];
const TOPUP_PACKS = [
  { amount: 10, naira: 1000, label: "Starter", color: "border-blue-500/30 bg-blue-500/5" },
  { amount: 25, naira: 2500, label: "Popular", color: "border-primary/50 bg-primary/5", badge: true },
  { amount: 50, naira: 5000, label: "Power Pack", color: "border-purple-500/30 bg-purple-500/5" },
  { amount: 100, naira: 10000, label: "Large", color: "border-amber-500/30 bg-amber-500/5" },
];

const TIER_RANK: Record<string, number> = { free: 0, pro: 1, premium: 1 }; // legacy Premium is displayed as Pro

export default function Pricing() {
  const { user, isLoading: authLoading, refetchUser } = useAuth();
  const { credits, topup, isTopupPending } = useCredits();
  const { toast } = useToast();
  const [loading, setLoading] = useState("");
  const [confirmingPayment, setConfirmingPayment] = useState(false);

  const storedTier = (user as any)?.subscriptionTier || "free";
  const currentTier = storedTier === "premium" ? "pro" : storedTier;

  // Previously subscription upgrades had NO post-payment confirmation flow at
  // all: Paystack's callback_url was hardcoded to /marketplace (wrong page,
  // wrong flow) and the dashboard never invalidated cached subscription/user
  // data — so a successful upgrade could sit "webhook-applied in the DB" for
  // a while with the app still showing the old (free) tier until a manual
  // refresh. This mirrors the working credit top-up confirmation pattern:
  // verify the reference, refetch the real user record, invalidate cached
  // credits, and show a clear confirmation before clearing the URL.
  useEffect(() => {
    if (authLoading || !user) return;
    // Paystack can append its own "?reference=" to our callback URL, so read the raw address instead of trusting URLSearchParams.
    const href = window.location.href;
    if (!/[?&]payment=success/.test(href)) return;
    const m = href.match(/(?:reference|trxref)=([^&?#]+)/);
    const reference = m ? decodeURIComponent(m[1]) : null;
    if (!reference) {
      // no reference in the address: let the server check every payment we started for this account
      apiRequest("POST", "/api/payments/sync", {}).then((r) => r.json()).then(async (d) => {
        if (d?.applied) { toast({ title: "Payment confirmed!", description: `You're now on the ${d.applied} plan.` }); await refetchUser(); }
      }).catch(() => {}).finally(() => window.history.replaceState({}, "", "/pricing"));
      return;
    }

    setConfirmingPayment(true);
    (async () => {
      try {
        const res = await apiRequest("POST", "/api/payments/verify", { reference });
        const data = await res.json();
        if (res.ok && data.success) {
          toast({ title: "Payment confirmed!", description: `You're now on the ${data.tier} plan.` });
          await refetchUser();
          queryClient.invalidateQueries({ queryKey: ["/api/user/credits"] });
          queryClient.invalidateQueries({ queryKey: ["/api/credits"] });
          queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
        } else {
          toast({
            title: "Payment received, but upgrade didn't apply",
            description: data.message || "Please contact support with your payment reference so we can fix this manually.",
            variant: "destructive",
          });
        }
      } catch {
        toast({
          title: "Couldn't confirm payment",
          description: "If you were charged, contact support with your payment reference — we'll fix it manually.",
          variant: "destructive",
        });
      } finally {
        setConfirmingPayment(false);
        window.history.replaceState({}, "", "/pricing");
      }
    })();
  }, [authLoading, user]);

  const handleUpgrade = async (tierId: string) => {
    setLoading(tierId);
    try {
      const response = await apiRequest("POST", "/api/payments/initialize", { tierId, email: user?.email });
      const data = await response.json();
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      } else {
        toast({ title: "Error", description: "Failed to initialize payment", variant: "destructive" });
      }
    } catch {
      toast({ title: "Error", description: "Payment initialization failed", variant: "destructive" });
    } finally {
      setLoading("");
    }
  };

  const handleDowngrade = async (tierId: string) => {
    setLoading(tierId);
    try {
      const response = await apiRequest("POST", "/api/subscription/downgrade", { targetTier: tierId });
      const data = await response.json();
      if (data.success) {
        toast({ title: "Plan changed", description: `You are now on the ${tierId} plan. Changes take effect immediately.` });
        // Force a page reload so useAuth reflects the new tier
        setTimeout(() => window.location.reload(), 1200);
      } else {
        toast({ title: "Error", description: data.message || "Failed to downgrade", variant: "destructive" });
      }
    } catch {
      toast({ title: "Error", description: "Downgrade failed", variant: "destructive" });
    } finally {
      setLoading("");
    }
  };

  if (confirmingPayment) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Confirming your payment...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      {/* Header */}
      <div className="sticky top-0 z-50 backdrop-blur-xl bg-background/80 border-b border-primary/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon" asChild className="hover-elevate">
                <Link href="/dashboard"><ArrowLeft className="h-5 w-5" /></Link>
              </Button>
              <div>
                <h1 className="text-2xl font-bold">Plans &amp; Credits</h1>
                <p className="text-sm text-muted-foreground">Choose your LENORY plan</p>
              </div>
            </div>
            {credits && (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-secondary/50 rounded-full border border-primary/20" data-testid="badge-current-credits">
                <Coins className="h-4 w-4 text-primary" />
                <span className="text-sm font-bold">{credits.isAdmin ? "∞" : credits.balance}</span>
                <span className="text-xs text-muted-foreground">credits left</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Credit Top-Up Section */}
        <div className="mb-16">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-primary/10 rounded-full text-primary text-sm font-medium mb-4">
              <Coins className="h-4 w-4" />
              No Subscription? No Problem.
            </div>
            <h2 className="text-2xl font-bold">Buy Credits On-Demand</h2>
            <p className="text-muted-foreground mt-2">₦100 per credit. Use credits for Paid Mode chat, image tools, Live AI and other metered AI services. You see the cost before each paid task.</p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {TOPUP_PACKS.map((pack) => (
              <Card key={pack.amount} className={`relative cursor-pointer hover-elevate border-2 ${pack.color}`} data-testid={`card-topup-${pack.amount}`}>
                {pack.badge && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <Badge className="bg-primary text-primary-foreground">
                      <Star className="h-3 w-3 mr-1" />
                      Popular
                    </Badge>
                  </div>
                )}
                <CardContent className="p-4 text-center">
                  <p className="text-3xl font-bold mb-1">{pack.amount}</p>
                  <p className="text-xs text-muted-foreground mb-3">credits</p>
                  <p className="font-semibold text-primary">₦{pack.naira.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground mb-4">{pack.label}</p>
                  <Button
                    className="w-full"
                    size="sm"
                    onClick={() => topup(pack.amount)}
                    disabled={isTopupPending}
                    data-testid={`button-buy-credits-${pack.amount}`}
                  >
                    {isTopupPending ? <RefreshCcw className="h-4 w-4 animate-spin" /> : "Buy Now"}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        {/* Subscription Plans */}
        <div className="mb-8 text-center">
          <h2 className="text-3xl font-bold mb-2">Or Subscribe for More Power</h2>
          <p className="text-muted-foreground">Pro lasts exactly 30 days. AI credits are purchased separately.</p>
        </div>

        <div className="grid md:grid-cols-2 gap-6 mb-16">
          {PRICING_TIERS.map((tier) => (
            <Card
              key={tier.id}
              className={`relative transition-all border-primary/20 ${tier.popular ? "ring-2 ring-primary scale-105 shadow-xl shadow-primary/20" : ""}`}
              data-testid={`card-pricing-${tier.id}`}
            >
              {tier.popular && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <Badge className="bg-primary text-primary-foreground" data-testid={`badge-popular-${tier.id}`}>
                    Most Popular
                  </Badge>
                </div>
              )}

              <CardHeader className="pb-4">
                <div className="flex items-center gap-2 mb-2">
                  {tier.id === "premium" && <Crown className="h-5 w-5 text-purple-500" />}
                  {tier.id === "pro" && <Zap className="h-5 w-5 text-blue-500" />}
                  {tier.id === "free" && <Coins className="h-5 w-5 text-muted-foreground" />}
                  <CardTitle className="text-2xl">{tier.name}</CardTitle>
                </div>
                <CardDescription>{tier.description}</CardDescription>
                <div className="mt-4">
                  <div className="flex items-baseline gap-1">
                    <span className="text-4xl font-bold">
                      {tier.priceNaira === 0 ? "Free" : `₦${tier.priceNaira.toLocaleString()}`}
                    </span>
                    {tier.priceNaira > 0 && <span className="text-muted-foreground">/30 days</span>}
                  </div>
                  <div className="flex items-center gap-1.5 mt-2">
                    <Coins className="h-4 w-4 text-primary" />
                    <span className="text-sm font-medium text-primary">{tier.credits}</span>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-6">
                {(() => {
                  const isCurrent = tier.id === currentTier;
                  const isLower = (TIER_RANK[tier.id] ?? 0) < (TIER_RANK[currentTier] ?? 0);
                                    if (isCurrent) {
                    return (
                      <Button className="w-full" variant="outline" disabled data-testid={`button-subscribe-${tier.id}`}>
                        Current Plan
                      </Button>
                    );
                  }
                  if (isLower) {
                    return (
                      <Button
                        className="w-full"
                        variant="ghost"
                        onClick={() => handleDowngrade(tier.id)}
                        disabled={loading !== ""}
                        data-testid={`button-subscribe-${tier.id}`}
                      >
                        {loading === tier.id ? "Switching..." : `Downgrade to ${tier.name}`}
                      </Button>
                    );
                  }
                  // isHigher — upgrade via Paystack
                  return (
                    <Button
                      className="w-full"
                      variant="default"
                      onClick={() => handleUpgrade(tier.id)}
                      disabled={loading !== ""}
                      data-testid={`button-subscribe-${tier.id}`}
                    >
                      {loading === tier.id ? "Processing..." : tier.cta}
                    </Button>
                  );
                })()}

                <div className="space-y-2">
                  {tier.features.map((feature, idx) => (
                    <div key={idx} className="flex items-start gap-2" data-testid={`feature-${tier.id}-${idx}`}>
                      <Check className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                      <span className="text-sm text-foreground">{feature}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Feature Comparison */}
        <div className="mb-16">
          <h2 className="text-2xl font-bold mb-6">Feature Comparison</h2>
          <div className="rounded-lg border border-primary/10 overflow-hidden">
            <div className="grid grid-cols-3 bg-secondary/30">
              <div className="p-4 font-semibold border-r border-primary/10 text-sm">Feature</div>
              <div className="p-4 font-semibold border-r border-primary/10 text-sm text-center">Free</div>
              <div className="p-4 font-semibold text-sm text-center text-primary">Pro</div>
            </div>
            {[
              { feature: "Ordinary simple chat", free: "Free Mode", pro: "Free or Paid Mode" },
              { feature: "Heavy chat and tool-assisted work", free: "Paid Mode + credits", pro: "Paid Mode + credits" },
              { feature: "Paid chat prices", free: "1 / 3 / 6 credits", pro: "1 / 3 / 6 credits" },
              { feature: "Image generation", free: "3 trials / 28 days", pro: "Paid per model" },
              { feature: "Image editing", free: "3 trials / 28 days", pro: "Paid per model" },
              { feature: "Live AI", free: "3 sessions / 28 days", pro: "1 credit per simple turn; up to 5 for tools" },
              { feature: "Projects", free: "5", pro: "20" },
              { feature: "Website Builder", free: "Not included", pro: "Included" },
              { feature: "Secure Automation", free: "Not included", pro: "Included" },
              { feature: "CBT and exam preparation", free: "Limited generation", pro: "Full features" },
              { feature: "Knowledge Base uploads", free: "3 files/minute", pro: "15 files/minute" },
              { feature: "Automatic credit refills", free: "None", pro: "None" },
              { feature: "Purchased credits", free: "Never expire", pro: "Never expire" },
            ].map((row, idx) => (
              <div key={idx} className={`grid grid-cols-3 border-t border-primary/10 ${idx % 2 === 0 ? "" : "bg-secondary/10"}`}>
                <div className="p-3 text-sm font-medium border-r border-primary/10">{row.feature}</div>
                <div className="p-3 text-sm text-center border-r border-primary/10 text-muted-foreground">{row.free}</div>
                <div className="p-3 text-sm text-center text-primary font-medium">{row.pro}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground mt-3">Image prices depend on the selected model and output. LENORY shows the exact credit cost before you confirm generation or editing.</p>
        </div>

        {/* FAQ */}
        <div>
          <h2 className="text-2xl font-bold mb-6">Frequently Asked Questions</h2>
          <div className="space-y-4">
            {[
              { q: "What are credits?", a: "One credit is worth ₦100. Credits pay for Paid Mode chat and other metered AI services. Simple Free Mode chat does not use credits. Paid chat costs 1 credit for simple tasks, 3 for medium tasks and 6 for heavy tasks." },
              { q: "Do purchased credits expire?", a: "No. Purchased credits remain in your wallet until you use them, including after your Pro subscription expires." },
              { q: "Does Pro include AI credits?", a: "No. Pro costs ₦5,000 for exactly 30 days and unlocks Pro features and Paid Mode eligibility. AI credits are purchased separately." },
              { q: "What are the Free trials?", a: "Free accounts receive 3 image-generation trials, 3 image-editing trials and 3 Live AI sessions in separate 28-day periods. Your reset date is shown in LENORY notifications." },
              { q: "How are images and voice charged?", a: "Image generation and editing show the selected model's exact credit cost before you confirm. Live AI costs 1 credit for a simple processed user turn and up to 5 credits when a tool or feature is used. Failed work and silence are not charged." },
              { q: "What happens when Pro expires?", a: "Your account returns to Free entitlements. Your purchased credit balance and transaction history remain." },
              { q: "What payment methods are accepted?", a: "Paystack supports the payment methods available at checkout, including cards and bank transfers." },
              { q: "Do you offer student discounts?", a: "Contact support@lenory.ai for special pricing for students and schools." },
            ].map((faq, idx) => (
              <div key={idx} className="p-4 rounded-lg border border-primary/10 hover-elevate">
                <h3 className="font-semibold mb-2">{faq.q}</h3>
                <p className="text-muted-foreground text-sm">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

