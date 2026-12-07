import attach_SharedMultichainResolverHandlers from "@/plugins/subgraph/shared-handlers/multi-chain/Resolver";

import attachMainnetENSv2Handlers from "./handlers/ensv2";
import attach_NameWrapper from "./handlers/NameWrapper";
import attach_Registrar from "./handlers/Registrar";
import attach_Registry from "./handlers/Registry";

export default function () {
  attachMainnetENSv2Handlers();
  attach_NameWrapper();
  attach_Registrar();
  attach_Registry();

  attach_SharedMultichainResolverHandlers();
}
