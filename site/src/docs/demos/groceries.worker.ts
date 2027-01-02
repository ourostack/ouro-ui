import { serveBrain } from "@/registry/ouro/lib/ouro/app-host-brain";
import { groceries } from "./groceries.brain";

serveBrain(groceries());
