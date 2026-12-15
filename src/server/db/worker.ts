import { readers } from "./readers.ts"
import { serve } from "./serve.ts"

/** Worker entry: started by `client.ts`, it answers named reads for the main thread. */
serve(readers)
