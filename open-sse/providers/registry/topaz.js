export default {
  hidden: true,
  // [ApRouter] media-only provider, di-hide dari UI (bukan utk coding)
  id: "topaz",
  alias: "topaz",
  display: {
    name: "Topaz",
    icon: "image",
    color: "#059669",
    textIcon: "TP",
    website: "https://topazlabs.com",
    notice: {
      apiKeyUrl: "https://topazlabs.com/account"
    }
  },
  category: "apikey",
  authType: "apikey",
  serviceKinds: [
    "image"
  ]
};
