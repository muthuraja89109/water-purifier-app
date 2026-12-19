import React from "react";
import { Modal, View, ActivityIndicator } from "react-native";
import { WebView } from "react-native-webview";

export default function RazorpayCheckout({ visible, order, user, onSuccess, onCancel }) {
  if (!order) return null;

  const html = `
  <html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="background:#fff">
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <script>
    var rzp = new Razorpay({
      key: "${order.keyId}",
      amount: ${order.amount},
      currency: "INR",
      order_id: "${order.orderId}",
      name: "Water Purifier Store",
      prefill: { name: "${user?.name || ""}", email: "${user?.email || ""}", contact: "${user?.phone || ""}" },
      theme: { color: "#0a84ff" },
      handler: function (r) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: "success", data: r }));
      },
      modal: { ondismiss: function () {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: "cancel" }));
      }}
    });
    rzp.on("payment.failed", function (r) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: "failed", data: r.error }));
    });
    rzp.open();
  </script></body></html>`;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1 }}>
        <WebView
          originWhitelist={["*"]}
          source={{ html }}
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState
          renderLoading={() => <ActivityIndicator style={{ flex: 1 }} size="large" />}
          onMessage={(e) => {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg.type === "success") onSuccess(msg.data);
            else onCancel();
          }}
        />
      </View>
    </Modal>
  );
}