const marbleCatalogue = "https://www.levantina.com/files/453ca4173fd89b2702e6231a652c6550/20006898/1/marble-catalogue-levantina-20252026.pdf";

// Swatches describe colours and geological features; no catalogue images are embedded.
export default {
  brand: "Levantina",
  collection: "Marble Catalogue 2025/2026 · Granite",
  url: marbleCatalogue,
  styles: [
    {
      id: "ivory-fine-vein", label: "象牙米黄细脉", color: "#dfc9a8", motif: "marble",
      ref: "Crema Marfil", url: marbleCatalogue + "#page=12",
    },
    {
      id: "pearl-limestone", label: "珍珠灰点石灰岩", color: "#d9d4c4", motif: "limestone",
      ref: "Caliza Luna", url: marbleCatalogue + "#page=14",
    },
    {
      id: "chalk-limestone", label: "粉白石灰岩", color: "#e8e3d8", motif: "limestone",
      ref: "Caliza Marbella", url: marbleCatalogue + "#page=16",
    },
    {
      id: "banded-travertine", label: "沙褐条纹洞石", color: "#b9a185", motif: "travertine",
      ref: "Travertino Vallanca (Vein Cut)", url: marbleCatalogue + "#page=26",
    },
    {
      id: "coffee-breccia", label: "咖啡网纹大理石", color: "#644b40", motif: "marble",
      ref: "Marrón Emperador", url: marbleCatalogue + "#page=30",
    },
    {
      id: "black-white-vein", label: "黑底白脉大理石", color: "#353437", motif: "marble",
      ref: "Negro Marquina", url: marbleCatalogue + "#page=32",
    },
    {
      id: "night-granite", label: "夜灰晶点花岗岩", color: "#535961", motif: "granite",
      ref: "Azul Noche", url: "https://www.levantina.com/files/b3f2a21c3f032bbdc27720d9d0b7fec0/10004203/1/azul-noche.pdf",
    },
    {
      id: "blue-gold-quartzite", label: "蓝底金脉石英岩", color: "#93a6ae", motif: "quartzite",
      ref: "Blue Roma", url: "https://www.levantina.com/en/granite/blue-roma---quartzite/",
    },
  ],
};
