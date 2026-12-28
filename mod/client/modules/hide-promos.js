  window.CleanDeezer.register({
    id: "hide-promos",
    title: "Скрытие промо-баннеров",
    description: "Визуально скрывает баннеры подписки, рекламные блоки и спонсорские плейлисты (чистый CSS).",
    defaultEnabled: true,

    setup(CD) {
      CD.addStyle(
        "hide-promos",
        `
        [data-testid="conversionBanner"],
        [data-testid="conversionBannerCTA"],
        [data-testid="conversionBoxCTA"],
        [data-testid="minibanner-root"],
        [data-testid="subscriptionBanner"],
        [data-testid^="adslot"],
        [data-testid="sponsored_playlist"] {
          display: none !important;
        }
        `
      );
    },

    teardown(CD) {
      CD.removeStyle("hide-promos");
    }
  });
