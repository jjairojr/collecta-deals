// A cara do formulário do cartão. Os campos são do Mercado Pago: só dá para mudar o que
// estas variáveis e textos alcançam. O resto (rótulos, botão) fica em app/globals.css.
// https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/additional-content/modify-css-variables
export const CARD_BRICK_VISUAL = {
  style: {
    // O "dark" traz o azul e o verde-água do Mercado Pago.
    theme: "default",
    customVariables: {
      textPrimaryColor: "#141416",
      textSecondaryColor: "#6f6f77",
      inputBackgroundColor: "#ffffff",
      formBackgroundColor: "#1f1f22",
      baseColor: "#f6559b",
      baseColorFirstVariant: "#e23d85",
      baseColorSecondVariant: "#e23d85",
      buttonTextColor: "#ffffff",
      errorColor: "#ff8fa8",
      outlinePrimaryColor: "#0b0b0c",
      outlineSecondaryColor: "#3a3a42",
      fontSizeMedium: "14px",
      // Campo com menos de 16px dá zoom no iPhone.
      fontSizeLarge: "16px",
      fontSizeExtraLarge: "18px",
      fontWeightSemiBold: "700",
      // Com mais de 6px o texto das parcelas sai cortado.
      inputVerticalPadding: "6px",
      inputHorizontalPadding: "12px",
      inputBorderWidth: "3px",
      inputFocusedBorderWidth: "3px",
      borderRadiusMedium: "10px",
      borderRadiusLarge: "0px",
      formPadding: "16px",
    },
  },
  texts: {
    formTitle: "Dados do cartão",
    expirationDate: { label: "Validade" },
    securityCode: { label: "Código de segurança" },
    cardholderName: { label: "Nome impresso no cartão", placeholder: "Como está no cartão" },
    cardholderIdentification: { label: "CPF ou CNPJ do dono do cartão" },
    installmentsSectionTitle: "Em quantas vezes?",
    selectInstallments: "Escolha as parcelas",
    formSubmit: "PAGAR",
  },
} as const;
