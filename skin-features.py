"""Make the model also return the features before its last layer, to find similar images."""
import sys

import onnx

model = onnx.load(sys.argv[1])
name = next(node.output[0] for node in model.graph.node if node.op_type == "Flatten")
model.graph.output.append(onnx.helper.make_tensor_value_info(name, onnx.TensorProto.FLOAT, [None, 256]))
onnx.checker.check_model(model)
onnx.save(model, sys.argv[1])
